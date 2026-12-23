import { expect, waitFor } from "storybook/test";

import type { page, userEvent } from "vitest/browser";

/*
 * The trusted pointer and keys of `vitest/browser`, for a story whose steps need a real `:hover`, a
 * real pointer path or a real Tab. They work in the story suite and not in Storybook, where
 * `importBrowserInput` gives nothing and the steps stop.
 */

export interface BrowserInput {
  page: typeof page;
  userEvent: typeof userEvent;
}

export interface Point {
  x: number;
  y: number;
}

/**
 * The input of `vitest/browser`, or nothing in Storybook, where the import does not resolve. A
 * browser that a test drives says so in `navigator.webdriver`, and there a failed import throws, so
 * that the steps cannot skip themselves and pass.
 */
export const importBrowserInput = async (): Promise<BrowserInput | undefined> => {
  try {
    return await import(/* @vite-ignore */ "vitest/browser");
  } catch (error) {
    if (navigator.webdriver) throw error;
    return undefined;
  }
};

const SLOW_STEPS = 60;
const SLOW_STEP_MS = 50;
const STOP_MS = 300;
const STILL_FRAMES = 5;

export const pause = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

export const findCentre = (box: DOMRect): Point => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

/** Resolves once the box of an element holds still for five frames: the inspector slides in. */
export const waitUntilStill = (element: Element): Promise<void> =>
  new Promise((resolve) => {
    const measure = (previousBox: string, stillCount: number): void => {
      const box = JSON.stringify(element.getBoundingClientRect());
      const count = box === previousBox ? stillCount + 1 : 0;
      if (count >= STILL_FRAMES) {
        resolve();
        return;
      }
      requestAnimationFrame(() => {
        measure(box, count);
      });
    };
    measure("", 0);
  });

/** A slow pointer, 0.2 px a millisecond, that stops for 0.3 s halfway, as a person who reads does. */
export const movePointerWithAStop = async (
  input: BrowserInput,
  from: Point,
  to: Point,
  step = 1,
): Promise<void> => {
  if (step > SLOW_STEPS) return;
  const fraction = step / SLOW_STEPS;
  const position = {
    x: from.x + (to.x - from.x) * fraction,
    y: from.y + (to.y - from.y) * fraction,
  };
  await input.userEvent.hover(document.documentElement, { position, force: true });
  await pause(step === SLOW_STEPS / 2 ? STOP_MS : SLOW_STEP_MS);
  await movePointerWithAStop(input, from, to, step + 1);
};

/**
 * The whole page at the width of a laptop, with the board drawn and a subject selected. For a story
 * that renders `Canvas` in a box of 1280 by 800 px. Nothing in Storybook, where the steps stop.
 */
export const openTheWholePage = async (select: () => void): Promise<BrowserInput | undefined> => {
  const input = await importBrowserInput();
  if (!input) return undefined;
  await input.page.viewport(1280, 800);
  await waitFor(
    () => {
      expect(document.querySelector(".board canvas")).not.toBeNull();
    },
    { timeout: 10_000 },
  );
  select();
  return input;
};
