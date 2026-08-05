import "../src/app/globals.css";

import type { Preview } from "@storybook/nextjs-vite";

/**
 * The app's own stylesheet, not a Storybook theme layered over it. This
 * project has one palette — `globals.css` says why: "There is no dark-mode
 * variant because there is no light mode" — so there is nothing here for a
 * light/dark toggle to switch between, unlike arch-type's own preview,
 * which this one otherwise follows. Importing the real file, rather than
 * hand-copying its tokens, is what keeps a story's colours from drifting
 * out of step with the app's.
 *
 * The padding decorator below is the one thing every story needs and no
 * component should have to supply for itself: a card or a button rendered
 * flush against the canvas edge reads as a layout bug, not a design choice.
 * `backgrounds` stays disabled for the same reason `layout: "fullscreen"`
 * does — the background is `body`'s, from the imported stylesheet, not a
 * Storybook chrome default fighting it.
 */
const preview: Preview = {
  parameters: {
    backgrounds: { disable: true },
    layout: "fullscreen",
  },
  decorators: [
    (Story) => (
      <div className="min-h-screen p-8">
        <Story />
      </div>
    ),
  ],
};

export default preview;
