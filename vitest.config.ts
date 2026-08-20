// Next loads `.env` itself; Vitest does not. The integration suite in
// `tests/db/**` needs DATABASE_URL, and without this it fails with the
// "supported configuration" message from `lib/prisma.ts` — which is correct
// but wildly misleading as a test failure.
import "dotenv/config";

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
     * tests that have no DOM to speak of. `db` splits on a different axis
     * entirely: it needs a real Postgres, which `node` and `dom` must not
     * depend on, since `pnpm test`/`pnpm check` are documented to run with
     * nothing but Node.
     *
     * A `projects` array runs every entry in it by default, so `db` living
     * here and `pnpm test` staying database-free are only both true because
     * `package.json`'s `test` script explicitly allow-lists `node`/`dom` via
     * `--project`, rather than invoking `vitest run` bare. `test:db` is the
     * mirror: `--project db` rather than `--dir tests/db`, which silently
     * matched nothing — neither `node` (excludes `tests/db/**`) nor `dom`
     * (only matches component tests under `tests/components`) — so
     * `pnpm test:db` had been running zero tests from `tests/db/` and
     * reporting success.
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
          // `tests/db/**` needs a real Postgres — that's the `db` project.
          //
          // `**/node_modules/**` rather than the top-level one: since the engine
          // became a workspace package, pnpm puts a `node_modules` inside it
          // too, and a bare `node_modules/**` left `packages/kzkt/node_modules`
          // matched — which collected `zod`'s own test suite into ours.
          exclude: ["**/node_modules/**", ".next/**", "tests/db/**"],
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
          browser: {
            enabled: true,
            provider: playwright({}),
            instances: [{ browser: "chromium" }],
            headless: true,
          },
        },
      },
      {
        extends: true,
        test: {
          name: "db",
          environment: "node",
          include: ["tests/db/**/*.test.ts"],
          // Every file in here truncates the whole `design`/`user` tables in
          // its own `beforeEach` — a real database, shared across the suite,
          // per `designs.db.test.ts`'s own rationale for not mocking it. Two
          // files racing in separate workers means one's `beforeEach` can
          // delete a row another file's test just created. Sequential file
          // execution is what a truncate-and-own-the-table fixture needs.
          fileParallelism: false,
          // Points `getPrisma()` at `.env.test`'s DATABASE_URL instead of
          // `.env`'s, and refuses to run at all if the two are the same or
          // `.env.test` is missing — see tests/setup-db.ts. Once, before
          // this existed, this project's own dev database was the thing
          // getting truncated.
          setupFiles: ["tests/setup-db.ts"],
        },
      },
    ],
  },
});
