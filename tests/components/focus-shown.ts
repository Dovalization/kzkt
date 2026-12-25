import { vi } from "vitest";

const { matches } = Element.prototype;

/**
 * Says whether a focus shows, as it does after a key and not after a press with the pointer. jsdom
 * guesses it from the events of the tests before, and a browser knows it.
 */
export const setFocusShown = (isShown: boolean): void => {
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector) {
    return selector === ":focus-visible" ? isShown : matches.call(this, selector);
  });
};
