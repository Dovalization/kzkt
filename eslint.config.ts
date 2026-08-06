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

const layerPatterns = (layers: string[]) =>
  layers.flatMap((layer) => [`@/${layer}`, `@/${layer}/*`, `**/${layer}/*`]);

const forbid = (layers: string[], message: string): Linter.RulesRecord => ({
  "no-restricted-imports": [
    "error",
    {
      patterns: [{ group: layerPatterns(layers), message }],
    },
  ],
});

/**
 * A fence that can also name packages, not only sibling folders.
 *
 * `forbid` above lists internal layers, which leaves a hole worth stating: it
 * would not stop `engine/` importing `react` or `pixi.js`. Nothing does today —
 * the only external import anywhere under `engine/` is `zod` — so the rule has
 * never been tested by a violation, which is precisely the kind of guarantee
 * that turns out to be a habit.
 *
 * Two groups rather than one, because the messages differ: reaching for a
 * sibling layer is an architecture mistake, and reaching for `pixi.js` is a
 * category error.
 */
const forbidReaching = (
  { layers, packages }: { layers: string[]; packages: string[] },
  message: string,
): Linter.RulesRecord => ({
  "no-restricted-imports": [
    "error",
    {
      patterns: [
        { group: layerPatterns(layers), message },
        {
          group: packages,
          message: `${message} That includes the package itself, not just modules that wrap it.`,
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
    "src/registry/generated.ts",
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
    /**
     * The pure side of every bounded context, marked by exclusion.
     *
     * The inverse of how `engine/**` does it, and deliberately. Most of this
     * codebase is pure — the whole solver, all the geometry, every schema — so
     * naming the pure side would make the common case carry a marker for the
     * sake of the exception. Naming the impure side is shorter and it FAILS
     * CLOSED: a new file dropped into a context is fenced by default and has to
     * earn its way out, where a `domain/` convention leaves anything outside
     * that folder silently unguarded.
     *
     * The exemptions are patterned rather than per-file — two folder globs and
     * two filename conventions — which is what stops the list rotting into an
     * inventory nobody trusts.
     *
     * Contexts arrive one commit at a time; a glob matching nothing enforces
     * nothing, so each is added to `files` as it is created and checked by a
     * deliberate violation the same day.
     */
    files: [
      "src/shared/**/*.ts",
      "src/simulation/**/*.ts",
      "src/registry/**/*.ts",
      "src/design/**/*.ts",
      "src/scenario/**/*.ts",
    ],
    ignores: [
      // The named impure side. Two folder globs and two filename conventions,
      // patterned rather than per-file so the list cannot rot into an inventory.
      "src/*/storage/**",
      "src/*/interaction/**",
      "src/*/store.ts",
      "src/*/cache.ts",
      "src/shared/infra/**",
      "src/shared/ui/**",
    ],
    rules: forbidReaching(
      {
        layers: ["app", "components", "render", "store", "lib", "interaction", "proxy"],
        packages: [
          "react",
          "react-dom",
          "next",
          "next/*",
          "pixi.js",
          "zustand",
          "zustand/*",
          "@prisma/client",
          "idb-keyval",
          "server-only",
          // Invariant 12: the registry is bundled at build time, not served, and
          // the engine runs client-side. A `node:fs` in here would break the
          // client bundle rather than fail a review — `scripts/` is outside
          // `src/` and reads YAML there, which is the whole point of the split.
          "node:*",
          "node:*/*",
          "fs",
          "fs/*",
          "path",
        ],
      },
      "This is the pure side: no renderer, no React, no I/O, no ambient state. Definitions arrive as arguments; nothing here loads them. `zod` is the one exception, because the schema is Zod.",
    ),
  },
  {
    /**
     * The renderer is downstream of everything and upstream of nothing.
     *
     * `BoardViewState` is a published language: fully resolved before it
     * crosses, one way, no back-channel. The file says so at length — the
     * registry is "handed in, never loaded here", the renderer "never calls
     * `solve()` itself", it "must not hold a second opinion about which finding
     * matters most" — and until now every word of that was a convention held by
     * comments.
     *
     * It was very nearly false. `board-view.ts` imported `@/store/interaction-store`,
     * which reads exactly like the renderer reaching into a store; it wanted
     * `Hovered` and `hoveredNodeId`, a type and a pure predicate that had simply
     * been written in the store's file. They live in `engine/hovered.ts` now, and
     * this rule is what keeps the next one from being written there.
     */
    files: ["src/render/**/*.ts"],
    rules: forbidReaching(
      {
        layers: ["app", "components", "store", "lib", "interaction"],
        packages: ["zustand", "zustand/*", "react", "react-dom", "next", "next/*"],
      },
      "render/ is told what to draw and never asks. It takes a resolved `BoardViewState` — no store, no solve, no registry load, and no second opinion about anything already decided upstream.",
    ),
  },
  {
    // No `any` where the numbers live.
    files: ["src/engine/**/*.ts", "src/store/**/*.ts"],
    rules: { "@typescript-eslint/no-explicit-any": "error" },
  },
]);
