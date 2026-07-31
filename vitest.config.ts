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
    environment: "node",
    // `tests/db/**` needs a real Postgres and runs via `pnpm test:db`.
    exclude: ["node_modules/**", ".next/**", "tests/db/**"],
  },
});
