import "@testing-library/jest-dom/vitest";
/**
 * jsdom ships no IndexedDB, and the canvas reaches for one now.
 *
 * A scenario scene reads its attempt off `scenario/storage/attempt.ts` on
 * mount, and `LightningFS` opens the database in its CONSTRUCTOR — so without
 * this every scenario test emitted an unhandled `ReferenceError: indexedDB is
 * not defined` while still passing, which is the false positive Vitest warns
 * about rather than a tidiness problem.
 *
 * First, and before the module graph, for the same reason `tests/workspace/*`
 * put it first: the database has to exist before anything that opens one is
 * evaluated.
 */
import "fake-indexeddb/auto";

import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

/**
 * `next/navigation`'s hooks assert an App Router context exists — real
 * outside a test, since `page.tsx` always renders under one, but a plain
 * `render()` here mounts no router at all. `attempt-provider.tsx`'s
 * `saveAndSignIn` (Phase 9, Phase 9) is the first thing in the
 * canvas provider stack to call `useRouter`, and every test that mounts
 * `CanvasProviders` mounts it too, whether or not that particular test ever
 * exercises the redirect. A global stub here is the fix, not a per-file mock
 * repeated everywhere `CanvasProviders` is: the router itself is not what any
 * of those tests are about.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    refresh: () => {},
    back: () => {},
    forward: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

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
 * mount the Objectives panel at all.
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

// jsdom has no Web Animations, and a component that plays one must not throw in a test.
if (!("animate" in Element.prototype)) {
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    writable: true,
    value: () => ({ cancel: () => {} }) as unknown as Animation,
  });
}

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
