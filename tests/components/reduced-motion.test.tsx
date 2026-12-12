import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InteractionProvider, useInteraction } from "@/components/canvas/interaction-provider";
import { onReducedMotion, REDUCED_MOTION_QUERY } from "@/shared/lib/motion";

/**
 * A `matchMedia` whose answer can change, plus the `change` event that says so.
 *
 * The global stub in `setup-dom.ts` is deliberately inert, which is right for
 * every other test and useless here: this file is about what happens when the
 * answer is yes, and when it turns into yes.
 */
const stubReducedMotion = (initiallyReduced: boolean) => {
  const listeners = new Set<() => void>();
  // A const-owned box rather than a `let`, which is the escape the rule names.
  const state = { matches: initiallyReduced };

  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        get matches() {
          return query === REDUCED_MOTION_QUERY && state.matches;
        },
        media: query,
        onchange: null,
        addEventListener: (_: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList,
  );

  return {
    set: (next: boolean) => {
      state.matches = next;
      for (const listener of listeners) listener();
    },
    listenerCount: () => listeners.size,
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("onReducedMotion", () => {
  it("fires straight away when the preference is already set", () => {
    stubReducedMotion(true);
    const whenReduced = vi.fn();

    onReducedMotion(whenReduced);

    expect(whenReduced).toHaveBeenCalledTimes(1);
  });

  it("stays quiet when it is not set, and fires when it turns on", () => {
    const query = stubReducedMotion(false);
    const whenReduced = vi.fn();

    onReducedMotion(whenReduced);
    expect(whenReduced).not.toHaveBeenCalled();

    query.set(true);
    expect(whenReduced).toHaveBeenCalledTimes(1);
  });

  it("does not fire when the preference turns OFF", () => {
    const query = stubReducedMotion(true);
    const whenReduced = vi.fn();

    onReducedMotion(whenReduced);
    query.set(false);

    // Once for the initial match, and not again. Turning the preference off is
    // not a request to start moving.
    expect(whenReduced).toHaveBeenCalledTimes(1);
  });

  it("unsubscribes", () => {
    const query = stubReducedMotion(false);

    const stop = onReducedMotion(() => {});
    expect(query.listenerCount()).toBe(1);

    stop();
    expect(query.listenerCount()).toBe(0);
  });
});

function RunningProbe() {
  const isAnimating = useInteraction((state) => state.isAnimating);
  return <output>{isAnimating ? "running" : "frozen"}</output>;
}

describe("the board's motion under the preference", () => {
  it("opens frozen when the user has asked for less motion", () => {
    stubReducedMotion(true);

    render(
      <InteractionProvider>
        <RunningProbe />
      </InteractionProvider>,
    );

    expect(screen.getByRole("status")).toHaveTextContent("frozen");
  });

  it("opens running otherwise — the documented default", () => {
    stubReducedMotion(false);

    render(
      <InteractionProvider>
        <RunningProbe />
      </InteractionProvider>,
    );

    expect(screen.getByRole("status")).toHaveTextContent("running");
  });

  it("freezes when the preference is turned on mid-session", () => {
    const query = stubReducedMotion(false);

    render(
      <InteractionProvider>
        <RunningProbe />
      </InteractionProvider>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("running");

    act(() => {
      query.set(true);
    });

    expect(screen.getByRole("status")).toHaveTextContent("frozen");
  });
});
