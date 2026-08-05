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
const config: StorybookConfig = {
  // `src/stories/`, not colocated with each component — the same convention
  // arch-type uses, and the glob still matches it since it is under `src/`.
  // Keeps a story free to cover a component through its real public props
  // rather than reaching into implementation detail a colocated file might
  // be tempted to.
  stories: ["../src/**/*.stories.@(ts|tsx)"],
  framework: {
    name: "@storybook/nextjs-vite",
    options: {},
  },
};

export default config;
