import { fileURLToPath } from "node:url";

import type { StorybookConfig } from "@storybook/nextjs-vite";

/**
 * Vite, not Webpack — `next.config.ts` is deliberately bare (no custom
 * webpack config to lose), Turbopack is already this project's dev default,
 * and `@storybook/nextjs-vite` is the framework's own current recommendation
 * for exactly that shape of project.
 *
 * Runs as a real browser page, unlike the Next.js dev-preview route this
 * replaced: Storybook does no server prerender, so `@/render` — which
 * imports `pixi.js`, and `pixi.js` touches `window` at import — can be
 * pulled into a story directly. No client-boundary indirection, no
 * `next/dynamic` with `ssr: false`.
 */
const stub = (name: string) => fileURLToPath(new URL(`./stubs/${name}.ts`, import.meta.url));

/**
 * Where a built Storybook is served from, as a `<base>` tag.
 *
 * `storybook build` emits RELATIVE asset paths on purpose — the Vite builder
 * hardcodes `base: './'` so a build can be dropped in any subfolder. That
 * works when the page is a directory URL and fails when it is not: served at
 * `/storybook`, `./sb-manager/runtime.js` resolves against `/` and every asset
 * 404s, which renders a blank page with a correct title.
 *
 * A `<base>` tag fixes it in the browser's own terms rather than by rewriting
 * the emitted paths, so the app can serve the design system at a clean
 * `/storybook` instead of `/storybook/index.html`.
 *
 * Production only. `storybook dev` serves from the root of its own port, where
 * this would send every asset request to a `/storybook/` that does not exist.
 */
const basePath = process.env.NODE_ENV === "production" ? '<base href="/storybook/" />' : "";

const config: StorybookConfig = {
  // `src/stories/`, not colocated with each component — the same convention
  // an earlier project used, and the glob still matches it since it is under `src/`.
  // Keeps a story free to cover a component through its real public props
  // rather than reaching into implementation detail a colocated file might
  // be tempted to.
  stories: ["../src/**/*.stories.@(ts|tsx)"],
  /*
   * Axe on every story, and on every story run as a test.
   *
   * `a11y.test` is set to `"todo"` in `preview.tsx` rather than `"error"`, so
   * violations are reported without failing the suite. That is a starting
   * position, not the destination — see the note there.
   */
  addons: ["@storybook/addon-a11y", "@storybook/addon-vitest"],
  framework: {
    name: "@storybook/nextjs-vite",
    options: {},
  },
  // The header draws the wordmark from `public/brand/`, at the path the app serves it on.
  staticDirs: [{ from: "../public/brand", to: "/brand" }],
  managerHead: (head) => `${basePath}${head}`,
  previewHead: (head) => `${basePath}${head}`,
  /**
   * Two modules that cannot exist in a browser, replaced by stand-ins.
   *
   * A canvas component reads its stores from `CanvasProviders`, and that nest
   * imports the Server Actions it persists through — so the whole server half
   * of the app arrives in the bundle behind an import a story never calls.
   * These are the same aliases `vitest.config.ts` installs, for the same
   * reason.
   *
   * **There were three, and the third was the load-bearing one.**
   * `@/shared/infra/prisma` was stubbed because `@prisma/adapter-pg` read
   * `Buffer` at module scope — a `ReferenceError` thrown before React mounted
   * anything, so the story showed a spinner forever with the failure only in
   * the console. Phase 36 deleted the module, and the stub went with it. The
   * shape it taught is still live: `preview.tsx` assigns a `Buffer` global for
   * `isomorphic-git`, which needs one and does not say so.
   *
   * Stubbing the leaves rather than the Server Action modules above them is
   * deliberate — seventeen actions across three files, against one session.
   *
   * The key of an account's local designs comes from a route behind the session, which
   * Storybook does not have, so that module is a stub too.
   */
  viteFinal: (viteConfig) => ({
    ...viteConfig,
    resolve: {
      ...viteConfig.resolve,
      alias: {
        ...viteConfig.resolve?.alias,
        "server-only": stub("server-only"),
        "@/shared/infra/auth": stub("auth"),
        "@/workspace/storage/workspace-key": stub("workspace-key"),
      },
    },
  }),
};

export default config;
