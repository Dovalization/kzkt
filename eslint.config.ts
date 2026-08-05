import js from "@eslint/js";
import { type ESLint, type Linter } from "eslint";
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import simpleImportSort from "eslint-plugin-simple-import-sort";
import globals from "globals";
import tseslint from "typescript-eslint";

/**
 * Layer boundaries, mechanical.
 *
 * `engine/` holds the document schema and the solver, and must stay pure — that
 * is invariant 1, and it is what makes the solve cache, run history and design
 * diff possible. `store/` owns the document and must stay renderer-agnostic:
 * commands emit a dirty-set and the renderer consumes it, never the reverse.
 *
 * The reference implementation this project borrows its structure from violates
 * the second rule in five files, and as a result its document cannot be mutated
 * headlessly. That is the failure this config exists to prevent.
 *
 * A glob that matches nothing enforces nothing, silently. Both globs match real
 * files now, and both were checked by adding a forbidden import and watching
 * lint reject it — a fence nobody has seen bite is a comment.
 */
/**
 * `eslint-plugin-react-hooks@7` declares `configs.flat` in a shape eslint 10's
 * `Plugin` type does not admit. It loads and runs correctly — the gap is in the
 * published types, not the plugin — so this is asserted once here rather than
 * dropping the config out of `tsc`, which would also stop it catching real
 * mistakes in the fences below.
 */
const reactHooksPlugin = reactHooks as unknown as ESLint.Plugin;

const forbid = (layers: string[], message: string): Linter.RulesRecord => ({
  "no-restricted-imports": [
    "error",
    {
      patterns: [
        {
          group: layers.flatMap((layer) => [`@/${layer}`, `@/${layer}/*`, `**/${layer}/*`]),
          message,
        },
      ],
    },
  ],
});

export default defineConfig([
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "node_modules/**",
    "next-env.d.ts",
    "src/lib/registry.generated.ts",
    "storybook-static/**",
  ]),
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: {
      "react-hooks": reactHooksPlugin,
      "simple-import-sort": simpleImportSort,
    },
    rules: {
      "simple-import-sort/imports": [
        "error",
        {
          groups: [
            // Side-effect imports first, and on their own. `import "server-only"`
            // is a marker whose whole job is to be visible at the top of the
            // file; sorting it in among the value imports buries it.
            ["^\\u0000"],
            ["^react", "^next"],
            ["^@?\\w"],
            ["^@/"],
            ["^\\."],
            ["^.*\\u0000$"],
          ],
        },
      ],
      "simple-import-sort/exports": "error",
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/no-non-null-assertion": "error",
      "no-restricted-syntax": [
        "error",
        {
          selector: "VariableDeclaration[kind='let']",
          message:
            "Use const and immutable flow. If mutation is genuinely required, isolate it behind a const-owned object or helper.",
        },
      ],
    },
  },
  {
    files: ["src/components/**/*.{ts,tsx}", "src/app/**/*.{ts,tsx}"],
    rules: reactHooks.configs.recommended.rules,
  },
  {
    // Invariant 1: solve() is pure. Same input, same output. `lib/` is where
    // Prisma, env and IndexedDB live, so it is on the wrong side of this line
    // even though it reads like a utility folder. `interaction/` touches the
    // DOM and the viewport; `auth`/`auth.config`/`proxy` are Next.js and
    // Prisma concerns — none of them belong on the pure side of this line.
    files: ["src/engine/**/*.ts"],
    rules: forbid(
      [
        "app",
        "components",
        "render",
        "store",
        "lib",
        "interaction",
        "auth",
        "auth.config",
        "proxy",
      ],
      "engine/ must stay pure — no renderer, no React, no I/O, no ambient state. ComponentDefs arrive as arguments; the engine never loads them. If it needs a helper, the helper belongs in engine/.",
    ),
  },
  {
    // The document is renderer-agnostic and headlessly mutable.
    files: ["src/store/**/*.ts"],
    rules: forbid(
      ["app", "components", "render", "interaction", "auth", "auth.config", "proxy"],
      "store/ owns the document and must stay renderer-agnostic. Commands emit a dirty-set; the renderer consumes it.",
    ),
  },
  {
    // No `any` where the numbers live.
    files: ["src/engine/**/*.ts", "src/store/**/*.ts"],
    rules: { "@typescript-eslint/no-explicit-any": "error" },
  },
]);
