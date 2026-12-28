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
 * Context boundaries, mechanical.
 *
 * Two rules, and between them they say what strategic-ddd says in
 * prose. Every bounded context is pure except at four named seams, and the
 * renderer is downstream of everything and upstream of nothing.
 *
 * Purity is invariant 1 and it is what makes the solve cache, run history and
 * design diff possible. It is marked by EXCLUSION — `storage/`, `interaction/`,
 * `store.ts`, `cache.ts` — because the pure side is the overwhelming majority
 * and because that way it fails closed: a new file in a context is fenced by
 * default and has to earn its way out.
 *
 * A document that reaches its renderer cannot be mutated headlessly. That is
 * the failure this config exists to prevent.
 *
 * A glob that matches nothing enforces nothing, silently. Every glob here
 * matches real files, each was checked as its context was created by adding a
 * forbidden import and watching lint reject it, and the two rules whose
 * subjects stopped existing — `engine/**` and `store/**` — were deleted rather
 * than left as reassurance. A fence nobody has seen bite is a comment.
 */
/**
 * `eslint-plugin-react-hooks@7` declares `configs.flat` in a shape eslint 10's
 * `Plugin` type does not admit. It loads and runs correctly — the gap is in the
 * published types, not the plugin — so this is asserted once here rather than
 * dropping the config out of `tsc`, which would also stop it catching real
 * mistakes in the fences below.
 */
const reactHooksPlugin = reactHooks as unknown as ESLint.Plugin;

/** The bounded contexts under `src/`, each with its own seams. */
const CONTEXTS = [
  "board",
  "design",
  "git-provider",
  "scenario",
  "shared",
  "simulation",
  "workspace",
];

const layerPatterns = (layers: string[]) =>
  layers.flatMap((layer) => [`@/${layer}`, `@/${layer}/*`, `**/${layer}/*`]);

/**
 * A fence, in two groups: sibling folders and packages.
 *
 * Naming packages is the half that used to be missing. The rule this replaced
 * listed internal layers only, so nothing would have stopped the pure side
 * importing `react` or `pixi.js` — and nothing did, which is how a guarantee
 * turns out to have been a habit. Verifying it during the move found two more
 * of the same shape: `node:fs` under `src/` breaks the client bundle rather
 * than failing review, and `zustand` in `render/` would make the renderer read
 * a store it is defined as never reading.
 *
 * Two groups rather than one because the messages differ. Reaching for a
 * sibling layer is an architecture mistake and the reader needs to know which
 * direction is wrong; reaching for `pixi.js` from a context is a category
 * error and needs no such explanation.
 */
const fence = (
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

const NO_LET = {
  selector: "VariableDeclaration[kind='let']",
  message:
    "Use const and immutable flow. If mutation is genuinely required, isolate it behind a const-owned object or helper.",
};

/** Each engine rounds these differently, so the same design gives different bits in each. */
const ENGINE_DEPENDENT_MATH = [
  "exp",
  "expm1",
  "log",
  "log1p",
  "log2",
  "log10",
  "pow",
  "cbrt",
  "hypot",
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "atan2",
  "sinh",
  "cosh",
  "tanh",
  "asinh",
  "acosh",
  "atanh",
];
const CORRECTLY_ROUNDED_MESSAGE =
  "Use `exp`, `log` or `pow` from `solver/correctly-rounded.ts`: the built-in functions round differently in each engine, so the CLI and the board would disagree (MODEL.md §8, item 29). Any other function needs a correctly rounded one there first.";

export default defineConfig([
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    // Bundled by `pnpm build:package`. Linting a bundle reports on the source
    // twice and on `esbuild`'s output once, and only the source is editable.
    "packages/*/dist/**",
    "packages/kzkt/standalone/**",
    "coverage/**",
    "node_modules/**",
    // A checkout of this repository for an agent. Its files are another branch.
    ".claude/worktrees/**",
    "next-env.d.ts",
    "packages/kzkt/src/registry/generated.ts",
    // Built Storybook. It lives under `public/` so the app can serve it at
    // `/storybook`, which puts a few megabytes of minified bundle inside the
    // linted tree — every rule here fires on it, none of them usefully.
    "public/storybook/**",
    // Measurement rigs kept beside the note that reports them. Their whole value
    // is being the thing that was actually run, so editing one to satisfy a
    // style rule would make it no longer that. Nothing imports them and no build
    // reaches them; they are evidence, not source.
    "docs/evidence/testbeds/**",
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
      /**
       * `const { params, ...rest } = node` is how you omit a key without
       * mutating, and `exactOptionalPropertyTypes` rules out the alternative of
       * assigning `undefined`. Omitting rather than leaving `{}` is load-bearing
       * here: `unsetParam`'s inverse has to restore a design that is deep-equal
       * to the one before, and an empty `params` moves the content hash.
       *
       * Configuring the option the rule provides for this idiom, rather than
       * suppressing it at each site — there are no `eslint-disable` comments in
       * `src/` and this should not be the first.
       */
      "@typescript-eslint/no-unused-vars": ["warn", { ignoreRestSiblings: true }],
      "no-restricted-syntax": [
        "error",
        NO_LET,
        /*
         * A thing that navigates is an anchor, whatever it looks like.
         *
         * `Button render={<Link/>}` keeps Base UI's `nativeButton` true, and it
         * says so at runtime: native button semantics are gone. The tempting
         * silence is `nativeButton={false}`, which is worse — a screen reader
         * then announces a link as a button, and has told somebody the wrong
         * thing about what pressing it does.
         *
         * The pattern was already decided and written down twice
         * (`app/connections/page.tsx`, `auth/connection-list.tsx`) and three
         * call sites did the opposite anyway, on two pages that have no story
         * for the axe pass to run against. So the guard is here rather than in
         * a story: a rule reaches every file, including the ones nobody has
         * written a story for yet.
         */
        {
          selector:
            "JSXElement[openingElement.name.name='Button'] > JSXOpeningElement > JSXAttribute[name.name='render'][value.expression.openingElement.name.name='Link']",
          message:
            "This navigates, so make it a Link wearing buttonVariants rather than a Button rendering a Link — see app/not-found.tsx.",
        },
      ],
    },
  },
  {
    files: ["src/components/**/*.{ts,tsx}", "src/app/**/*.{ts,tsx}"],
    rules: reactHooks.configs.recommended.rules,
  },
  {
    /**
     * One import site for the registry, under `components/`.
     *
     * `canvas/registry.ts` re-exports it and is the only file here allowed to load it, so a later
     * change (a trimmed client payload, a different source) edits one file. Scoped to
     * `components/` on purpose: `app/` pages legitimately load the registry server-side.
     */
    files: ["src/components/**/*.{ts,tsx}"],
    ignores: ["src/components/canvas/registry.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "kzkt/registry/loader",
              message:
                "Import from `@/components/canvas/registry` instead — one import site, so a payload or source change edits one file.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["tests/journeys/**/*.ts"],
    ignores: ["tests/journeys/journey-test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@playwright/test",
              importNames: ["test"],
              message:
                "Import `test` from `./journey-test`, which fails a journey on an error that the app logs.",
            },
          ],
        },
      ],
    },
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
     *
     * Most of these live in `packages/kzkt/` since Phase 22, where the package
     * boundary does part of the same job — the package cannot import the app,
     * because the app is not a dependency of it. The package has no impure leaf:
     * `design/store.ts` and `simulation/cache.ts` left it for the app, so the
     * `zustand` ban below holds for every file in it with no exception.
     */
    files: [
      "src/shared/**/*.ts",
      "src/board/**/*.ts",
      "src/design/**/*.ts",
      "src/git-provider/**/*.ts",
      "src/scenario/**/*.ts",
      "src/simulation/**/*.ts",
      "src/workspace/**/*.ts",
      "packages/kzkt/src/**/*.ts",
    ],
    ignores: [
      // The named impure side. Folder globs and filename conventions, patterned
      // rather than per-file so the list cannot rot into an inventory.
      "src/*/storage/**",
      "src/*/interaction/**",
      "src/*/store.ts",
      "src/*/cache.ts",
      "src/shared/infra/**",
      "packages/kzkt/src/registry/generated.ts",
      // The CLI is the shell around the engine, and reading files is its whole
      // job. The fence forbidding `node:*` on the pure side is what makes that
      // split structural rather than a convention — the engine CANNOT read a
      // file, so `cli/` is where the disk lives and the only place it can.
      "packages/kzkt/src/cli/**",
    ],
    rules: fence(
      {
        layers: ["app", "components", "render", "store", "shared/infra", "interaction", "proxy"],
        packages: [
          "react",
          "react-dom",
          "next",
          "next/*",
          "pixi.js",
          "zustand",
          "zustand/*",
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
     * `solve()` itself", it "must not hold a second opinion about which issue
     * matters most" — and until now every word of that was a convention held by
     * comments.
     *
     * It was very nearly false. `board-view.ts` imported `@/store/interaction-store`,
     * which reads exactly like the renderer reaching into a store; it wanted
     * `Hovered` and `getHoveredNodeId`, a type and a pure predicate that had simply
     * been written in the store's file. They live in `engine/hovered.ts` now, and
     * this rule is what keeps the next one from being written there.
     */
    files: ["src/render/**/*.ts"],
    rules: fence(
      {
        layers: ["app", "components", "store", "shared/infra", "interaction"],
        packages: ["zustand", "zustand/*", "react", "react-dom", "next", "next/*"],
      },
      "render/ is told what to draw and never asks. It takes a resolved `BoardViewState` — no store, no solve, no registry load, and no second opinion about anything already decided upstream.",
    ),
  },
  {
    /**
     * The three directions that `no-restricted-imports` cannot see, because a seam is a file or a
     * folder INSIDE a context (`board/store.ts`, `design/storage/`), not a top-level layer.
     *
     * A rule of its own rather than more patterns in the fences above: two configs that both set
     * `no-restricted-imports` for one file do not merge, and the later one silently replaces the
     * fence. What breaks today is in `eslint-suppressions.json`, with its count.
     */
    files: ["src/**/*.ts", "src/**/*.tsx"],
    rules: {
      "import/no-restricted-paths": [
        "error",
        {
          zones: [
            {
              target: "./src/render",
              from: CONTEXTS.map((context) => `./src/${context}/store.ts`),
              message: "render/ is told what to draw and never asks: it reads no store.",
            },
            {
              target: CONTEXTS.map((context) => `./src/${context}/store.ts`),
              from: "./src/render",
              message: "A store stays renderer-agnostic: it imports nothing from render/.",
            },
            ...CONTEXTS.map((context) => ({
              target: `./src/${context}`,
              from: CONTEXTS.filter((other) => other !== context).map(
                (other) => `./src/${other}/storage`,
              ),
              message:
                "A context does not reach into another context's storage/: the owning context offers what it needs.",
            })),
          ],
        },
      ],
    },
  },
  {
    // No `any` where the numbers live.
    files: [
      "src/board/**/*.ts",
      "src/design/**/*.ts",
      "src/shared/**/*.ts",
      "src/git-provider/**/*.ts",
      "src/scenario/**/*.ts",
      "src/simulation/**/*.ts",
      "src/workspace/**/*.ts",
      "packages/kzkt/src/**/*.ts",
    ],
    rules: { "@typescript-eslint/no-explicit-any": "error" },
  },
  {
    // The solver's figures are the same bits in every engine. Only the four basic operations
    // and `Math.sqrt` are rounded the same everywhere.
    files: ["packages/kzkt/src/simulation/**/*.ts"],
    ignores: ["packages/kzkt/src/simulation/solver/correctly-rounded.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        ...ENGINE_DEPENDENT_MATH.map((property) => ({
          object: "Math",
          property,
          message: CORRECTLY_ROUNDED_MESSAGE,
        })),
      ],
      "no-restricted-syntax": [
        "error",
        NO_LET,
        { selector: "BinaryExpression[operator='**']", message: CORRECTLY_ROUNDED_MESSAGE },
        { selector: "AssignmentExpression[operator='**=']", message: CORRECTLY_ROUNDED_MESSAGE },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}", "packages/kzkt/src/**/*.ts"],
    // Type information, for the one rule that needs it.
    languageOptions: { parserOptions: { projectService: true } },
    // A thrown `undefined` passes a `toThrow` given a pattern or a text, so no test sees it.
    rules: { "@typescript-eslint/only-throw-error": "error" },
  },
]);
