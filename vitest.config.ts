import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { playwright } from "@vitest/browser-playwright";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

import { TimeSequencer } from "./scripts/ci/time-sequencer";

/**
 * Vitest 4 resolves tsconfig `paths` natively, which is the whole reason this
 * file is short: the `@/` alias used to come from `vite.config.ts`, and
 * deleting that would otherwise have broken every suite at import.
 */
/**
 * No test asserts a duration through this limit. At vitest's default of 5 s, two solver tests
 * that take 1.5 s alone ran past it in a full run on a loaded machine. The tests that need
 * longer still set their own limit.
 */
const TEST_TIMEOUT_MS = 20_000;

const SOURCE_ROOT = fileURLToPath(new URL("./src", import.meta.url));
const SOURCE_FILE = /\.tsx?$/;
const TYPE_ONLY_IMPORT = /import\s+type\s[^;]*?from\s*["'][^"']+["']/gs;
const PREBUNDLED_SPECIFIER =
  /(?:from\s*|import\s*\(\s*|import\s*)["'](@base-ui\/react\/[^"']+|(?:@isomorphic-git\/lightning-fs|isomorphic-git)(?:\/[^"']+)?)["']/g;

/**
 * The package subpaths the app imports, which Vite must optimise before the first test runs.
 *
 * Vite keeps the optimised dependencies in `node_modules/.cache/storybook` and reuses them while
 * its config is unchanged, so a subpath that a story meets for the first time is found in the
 * middle of a run. Vite then reloads the page, and every story running at that moment fails with
 * an empty `TypeError`. Listing a specifier in `optimizeDeps.include` changes the config, so Vite
 * optimises it at start-up instead. The list is read from the source, so a new import joins it
 * with no edit here. A type-only import has no runtime module and stays out.
 */
export const findPrebundledSpecifiers = (sources: Iterable<string>): string[] => {
  const specifiers = new Set<string>();

  for (const source of sources) {
    const runtimeSource = source.replace(TYPE_ONLY_IMPORT, "");
    for (const match of runtimeSource.matchAll(PREBUNDLED_SPECIFIER)) {
      if (match[1] !== undefined) specifiers.add(match[1]);
    }
  }

  return [...specifiers].sort();
};

const readSourceFiles = (): string[] =>
  readdirSync(SOURCE_ROOT, { recursive: true, encoding: "utf8" })
    .filter((path) => SOURCE_FILE.test(path))
    .map((path) => readFileSync(`${SOURCE_ROOT}/${path}`, "utf8"));

export const listPrebundledSpecifiers = (): string[] => findPrebundledSpecifiers(readSourceFiles());

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: {
      // See tests/stubs/server-only.ts for why this is an alias rather than a
      // `resolve.conditions` entry.
      "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)),
      // See tests/stubs/auth.ts. Our own module rather than `next-auth` itself:
      // the failure comes from deep inside the package (`next-auth/lib/env.js`
      // resolving `next/server`), so aliasing the package's entry point alone
      // would not reach it.
      "@/shared/infra/auth": fileURLToPath(new URL("./tests/stubs/auth.ts", import.meta.url)),
    },
  },
  test: {
    /**
     * Three projects. `node` and `dom` split on environment cost — `jsdom`
     * costs startup per worker, so making it global would tax seven hundred
     * tests that have no DOM to speak of.
     *
     * **There was a fourth, and Phase 35 took its subject away.** `db` ran
     * `tests/db/**` against a real Postgres; designs left the table, the last
     * suite there went with them, and a project whose glob matches nothing
     * enforces nothing — silently, which this repo has been bitten by once
     * already and records under "when a glob's subject stops existing, delete
     * the rule". Phase 36 removes what is left of Postgres.
     *
     * `extends: true` inherits the `resolve` block above — the `@/` alias and
     * the `server-only` stub — which every project needs.
     */
    sequence: { sequencer: TimeSequencer },
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          // Not `tests/**`: `scripts/check-code-style.test.ts` and its
          // false-positives twin live beside the checker they cover, and
          // scoping to a directory silently dropped both.
          include: ["**/*.test.ts"],
          //
          // `**/node_modules/**` rather than the top-level one: since the engine
          // became a workspace package, pnpm puts a `node_modules` inside it
          // too, and a bare `node_modules/**` left `packages/kzkt/node_modules`
          // matched — which collected `zod`'s own test suite into ours.
          exclude: ["**/node_modules/**", ".next/**", ".claude/worktrees/**", ".local/**"],
          setupFiles: ["tests/setup-git-env.ts", "tests/setup-workspace-key.ts"],
          testTimeout: TEST_TIMEOUT_MS,
          // `next-auth` imports `next/server` with no extension, which Node cannot resolve and Vite
          // can. `tests/app/ended-session.test.ts` runs the real one.
          server: { deps: { inline: ["next-auth"] } },
        },
      },
      {
        /*
         * Benchmarks, reported rather than asserted — `vitest bench`, which is
         * tinybench and ships with vitest, so the standard costs no dependency.
         *
         * Its own project for the reason `stories` has one: it is slow, it is
         * machine-dependent, and a number that varies with what else the
         * machine is doing has no business failing a pull request. What DOES
         * guard against a regression is `tests/simulation/solver-scaling.test.ts`, which
         * asserts a shape rather than a duration and runs with everything else.
         *
         * `*.bench.ts` rather than `*.test.ts`, so `node`'s include cannot
         * collect these and run them as tests with no assertions in them.
         */
        extends: true,
        test: {
          name: "bench",
          environment: "node",
          include: ["tests/bench/**/*.bench.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "dom",
          environment: "jsdom",
          // `.tsx` is the whole selector: a component test renders JSX and a
          // node test does not, so the extension already says which is which
          // and no file has to be listed anywhere.
          include: ["tests/components/**/*.test.tsx"],
          setupFiles: [
            "tests/setup-git-env.ts",
            "tests/setup-workspace-key.ts",
            "tests/setup-dom.ts",
          ],
          testTimeout: TEST_TIMEOUT_MS,
        },
      },
      {
        /*
         * Every story, rendered in a real browser.
         *
         * `build-storybook` proves the stories BUNDLE; this proves they render,
         * which is a different failure and the one that actually bit — a
         * package reading `Buffer` at module scope built fine and threw before
         * React mounted. The ten stories carrying a `play` function become
         * assertions here for free.
         *
         * `extends: true` is deliberately ABSENT. The aliases above exist to
         * keep server code out of a Node test process; a story resolves the
         * same three through `.storybook/main.ts`, which this plugin reads, and
         * inheriting both would leave two answers to the same question.
         *
         * Allow-listed out of `pnpm test`, which runs with nothing but Node:
         * this one needs a Playwright browser on disk. CI runs it in a job of its
         * own (ADR-053).
         *
         * No `setProjectAnnotations` in a setup file: since Storybook 10.3 the
         * addon applies the preview's annotations itself, and such a file makes
         * it SKIP its own provisioning — so the file that looks like it is
         * wiring the preview up is the file stopping it.
         */
        plugins: [
          storybookTest({
            configDir: fileURLToPath(new URL("./.storybook", import.meta.url)),
            storybookScript: "pnpm storybook --ci",
          }),
        ],
        optimizeDeps: { include: listPrebundledSpecifiers() },
        test: {
          name: "stories",
          setupFiles: ["tests/setup-stories-pointer.ts"],
          /*
           * One file at a time: parallel files each want their own browser
           * context, and contend for it. Measured on eight cores, 16.97s
           * parallel against 21.88s serial, while setup fell 27.15s -> 3.53s
           * and import 29.65s -> 3.08s. Five seconds buys a steadier suite.
           */
          fileParallelism: false,
          browser: {
            enabled: true,
            provider: playwright({}),
            instances: [{ browser: "chromium" }],
            headless: true,
          },
        },
      },
    ],
  },
});
