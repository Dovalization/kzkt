import "@testing-library/jest-dom/vitest";

import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

/**
 * What jsdom does not ship, and what Testing Library assumes.
 *
 * Both halves are explicit because this repo does not set `globals: true` —
 * tests import `describe`/`it`/`expect` by name, which is the convention the
 * whole corpus follows. Testing Library's automatic cleanup hooks the global
 * `afterEach`, so with no globals it never runs and unmounted trees pile up
 * across files — which reads as a flaky suite rather than a missing setup.
 *
 * The jest-dom import is the `/vitest` entrypoint rather than `/matchers` plus
 * a hand-written `expect.extend`. Both register the matchers; only this one
 * also carries the module augmentation, so without it `toBeInTheDocument`
 * works at runtime and fails `tsc`.
 */
afterEach(cleanup);

/**
 * Base UI reaches for both of these on mount — popover, tooltip and select all
 * measure their anchor and ask about the colour scheme — and jsdom implements
 * neither. Without them a component that merely CONTAINS a popover throws at
 * render, so this is not about testing positioning; it is about being able to
 * mount the quest log at all.
 *
 * Deliberately inert rather than clever. Nothing here asserts on layout: jsdom
 * has no layout engine, every rect is zero, and a polyfill that pretended
 * otherwise would invite tests that believe it. Positioning is verified in the
 * browser, which is where it is real.
 */
class InertResizeObserver implements ResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

globalThis.ResizeObserver ??= InertResizeObserver;

globalThis.matchMedia ??= (query: string): MediaQueryList =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList;
