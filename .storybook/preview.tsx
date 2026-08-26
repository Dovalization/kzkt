import "../src/app/globals.css";

import { Buffer } from "buffer";

import { fontVariables } from "../src/app/fonts";
import { releaseHeldCalls, stubControl } from "../src/stories/stub-control";

/**
 * `Buffer`, because `isomorphic-git` reaches for it and Vite does not put one
 * there.
 *
 * Next's client build supplies the polyfill, so the app has always worked and
 * nothing noticed. Storybook's Vite does not, and the failure was not a build
 * error: the working copy simply threw `Buffer is not defined` on its first
 * write, the binding caught it the way it catches a full disk, and the status
 * bar said "cannot reach the repository". A story asserting a `*` on the
 * branch then PASSED — the tree was dirty because the repository was half
 * created, not because anything had been edited.
 *
 * The same shape `stubs/server-only.ts` exists for: something that is fine in
 * Next and absent under another bundler. `stubs/prisma.ts` was the third case
 * and the one that named the pattern; Phase 36 deleted the module it stood in
 * for, so this is what carries it. Assigned unconditionally rather than with
 * `??=`, so a partial global from some other polyfill cannot win.
 */
(globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;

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
/*
 * The faces, on the ROOT — and it has to be the root.
 *
 * `next/font` mints a hashed family name at build time and `layout.tsx` puts it
 * on `<html>`. Storybook renders no layout, so `--font-mono-loaded` was simply
 * absent and every story drew in the system sans, `font-mono` included — the
 * canvas's own typeface missing from its own reference page, quietly enough to
 * miss.
 *
 * Putting the variables on a wrapper `<div>` is the obvious fix and does not
 * work, which is worth writing down. `globals.css` declares
 * `--font-mono: var(--font-mono-loaded), <system tail>` on `:root`, and a
 * custom property is substituted where it is DECLARED rather than where it is
 * used. With `--font-mono-loaded` on a descendant, `:root`'s `--font-mono` is
 * still resolved without it, becomes guaranteed-invalid, and inherits down
 * that way — so the system tail never gets its turn either. The two have to
 * meet on the same element.
 *
 * Imperative because a decorator cannot reach outside `#storybook-root`.
 * Declared in `src/app/fonts.ts` rather than here: a second `next/font` call
 * mints a SECOND hashed name, which is a different font wearing the same
 * variable.
 */
document.documentElement.classList.add(...fontVariables.split(" "));

const preview: Preview = {
  /*
   * Every story starts with the stubs answering normally.
   *
   * `stubControl` is one module shared by every story in the run, so a story
   * that holds the session pending relies on its own cleanup landing before the
   * next story's `play` begins — and it does not always. Resetting here makes
   * the leak unrepresentable rather than something each story has to defend
   * against. See `src/stories/stub-control.ts`.
   */
  beforeEach: () => {
    stubControl.sessionNeverResolves = false;
    releaseHeldCalls();
  },

  parameters: {
    backgrounds: { disable: true },
    layout: "fullscreen",
    /*
     * The App Router's `useRouter`, not the Pages one.
     *
     * The framework mocks `next/navigation` either way, but it only mounts the
     * app-router provider when this is set — without it, every component that
     * calls `useRouter` throws "invariant expected app router to be mounted"
     * at mount rather than at the call. This app has no `pages/` directory, so
     * the choice is global rather than per-story.
     */
    nextjs: { appDirectory: true },
    /*
     * Axe, failing rather than reporting.
     *
     * It started at `"todo"` — reporting only — because this app had never
     * been measured and starting at `"error"` offers two bad options on a
     * fresh backlog: a permanently red check, or disabling rules to get green.
     * The backlog is empty now, cleared by fixing what it found rather than by
     * editing this line, so the check can hold the line it was always meant to.
     *
     * A single story can still opt out with
     * `parameters: { a11y: { test: "todo" } }` — which reports without failing,
     * and is the honest way to land a known gap rather than turning the whole
     * check off.
     *
     * `region` is off because it fires on every story by construction: axe
     * wants top-level content inside a landmark, and a story renders one
     * component with no page around it. That is a fact about the harness, not
     * about the component.
     */
    a11y: {
      test: "error",
      config: { rules: [{ id: "region", enabled: false }] },
    },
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
