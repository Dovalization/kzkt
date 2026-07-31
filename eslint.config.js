import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import simpleImportSort from "eslint-plugin-simple-import-sort";
import globals from "globals";
import tseslint from "typescript-eslint";

/**
 * Layer boundaries, mechanical.
 *
 * `state/` must not import from `render/` — that is the renderer-agnostic
 * invariant. `solve/` must stay pure, so it reaches for nothing but `state/`.
 * The reference implementation this project borrows its structure from
 * violates the first rule in five files, and as a result its document cannot
 * be mutated headlessly. That is the failure this config exists to prevent.
 */
const forbid = (layers, message) => ({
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

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", "coverage/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    languageOptions: {
      globals: { ...globals.browser },
    },
    plugins: {
      "react-hooks": reactHooks,
      "simple-import-sort": simpleImportSort,
    },
    rules: {
      "simple-import-sort/imports": [
        "error",
        {
          groups: [["^react"], ["^@?\\w"], ["^@/"], ["^\\."], ["^.*\\u0000$"]],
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
    files: ["src/ui/**/*.{ts,tsx}"],
    rules: reactHooks.configs.recommended.rules,
  },
  {
    // Invariant: the document is renderer-agnostic and headlessly mutable.
    files: ["src/state/**/*.ts"],
    rules: forbid(
      ["render", "interaction", "persistence", "ui", "registry"],
      "state/ owns the document and must stay renderer-agnostic. Commands emit a dirty-set; the renderer consumes it. registry/ loads documents, so it depends on state/ and never the reverse.",
    ),
  },
  {
    // Invariant 1: solve() is pure. Same input, same output.
    files: ["src/solve/**/*.ts"],
    rules: forbid(
      ["render", "interaction", "persistence", "ui", "registry"],
      "solve() must be pure — no renderer, no I/O, no ambient state. It reads state/ types and nothing else. ComponentDefs arrive as arguments; the solver never loads them.",
    ),
  },
  {
    // No `any` where the numbers live.
    files: ["src/state/**/*.ts", "src/solve/**/*.ts"],
    rules: { "@typescript-eslint/no-explicit-any": "error" },
  },
);
