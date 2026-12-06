import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { playwright } from "@vitest/browser-playwright";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Vitest 4 resolves tsconfig `paths` natively, which is the whole reason this
 * file is short: the `@/` alias used to come from `vite.config.ts`, and
 * deleting that would otherwise have broken every suite at import.
 */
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
          exclude: ["**/node_modules/**", ".next/**", ".claude/worktrees/**"],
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
         * guard against a regression is `tests/solver-scaling.test.ts`, which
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
          setupFiles: ["tests/setup-dom.ts"],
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
         * Allow-listed out of `pnpm test` for the same reason `db` is: that
         * script is documented to run with nothing but Node, and this one needs
         * a Playwright browser on disk. `pnpm test:stories` is the mirror.
         *
         * No `setupFiles`: since Storybook 10.3 the addon applies the preview's
         * annotations itself, and a `setProjectAnnotations` file alongside it
         * makes the addon SKIP its own provisioning — so the file that looks
         * like it is wiring the preview up is the file stopping it.
         */
        plugins: [
          storybookTest({
            configDir: fileURLToPath(new URL("./.storybook", import.meta.url)),
            storybookScript: "pnpm storybook --ci",
            /*
             * Where a failing story can be opened.
             *
             * The failure output prints a link to the story, and it defaults to
             * `localhost:6006` — right on a laptop, useless in CI, where no
             * Storybook is running. `SB_URL` points at the published one; the
             * app serves it at `/storybook` (`next.config.ts`).
             *
             * Spread rather than passed as `undefined`, because
             * `exactOptionalPropertyTypes` makes an explicit `undefined`
             * different from an absent key — and absent is what restores the
             * localhost default a laptop wants.
             */
            ...(process.env.SB_URL && { storybookUrl: process.env.SB_URL }),
          }),
        ],
        test: {
          name: "stories",
          /*
           * One file at a time, and it is the flake that bought this.
           *
           * The suite failed on two consecutive pull requests with the same
           * signature: `Cannot connect to the iframe`, `Failed to fetch
           * dynamically imported module`, **zero assertion failures**, and
           * exactly 50 of 63 files completing both times. A number that stable
           * is contention rather than chance — parallel files each want their
           * own browser context, and a two-core runner cannot give them one.
           *
           * Measured on eight cores: 16.97s parallel against 21.88s serial, and
           * setup collapses 27.15s -> 3.53s with import 29.65s -> 3.08s. That
           * ratio IS the contention, and five seconds is what it costs to stop
           * paying it. The suite is 58s of a 4m36s job either way; `pnpm check`
           * is the rest, most of it the Next production build.
           *
           * The alternatives were worse. Local-only turns axe back off in
           * practice — it was tightened from `todo` to `error` on purpose, and
           * a gate nobody runs is not tightened. `continue-on-error` pays the
           * whole minute and gates nothing. If this still flakes, `retry` is
           * the next lever and keeps the gate; disabling does not.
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
