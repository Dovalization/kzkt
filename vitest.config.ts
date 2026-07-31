import { defineConfig } from "vitest/config";

/**
 * Vitest 4 resolves tsconfig `paths` natively, which is the whole reason this
 * file is three lines: the `@/` alias used to come from `vite.config.ts`, and
 * deleting that would otherwise have broken both suites at import.
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    exclude: ["node_modules/**", ".next/**"],
  },
});
