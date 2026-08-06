// Next loads `.env` itself; Vitest does not. The integration suite in
// `tests/db/**` needs DATABASE_URL, and without this it fails with the
// "supported configuration" message from `lib/prisma.ts` — which is correct
// but wildly misleading as a test failure.
import "dotenv/config";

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
    },
  },
  test: {
    /**
     * Two projects, because there are two environments and only one of them is
     * cheap.
     *
     * The node suite is the bulk of the corpus and runs in about two seconds;
     * `jsdom` costs startup per worker, so making it global would tax seven
     * hundred tests that have no DOM to speak of. Split, each file pays only
     * for what it needs, and `pnpm test` still runs both.
     *
     * `extends: true` inherits the `resolve` block above — the `@/` alias and
     * the `server-only` stub — which both projects need.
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
          // `tests/db/**` needs a real Postgres and runs via `pnpm test:db`.
          exclude: ["node_modules/**", ".next/**", "tests/db/**"],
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
    ],
  },
});
