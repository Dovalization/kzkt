import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DEFAULT_CAMERA } from "@/board/projection";
import { attachCursorSource } from "@/realtime/interaction/cursor-source";

import type { Point } from "@/board/projection";

/**
 * The pointer, as other people receive it.
 *
 * In the `dom` project rather than beside the other realtime tests because it
 * is the one piece of this phase that is genuinely about DOM events — `node`
 * has no `HTMLCanvasElement` to check a target against. Not a component, but
 * `tests/components/` is where jsdom is.
 *
 * What is worth pinning here is every path that publishes `undefined`. A cursor
 * that stops being published simply FREEZES on everyone else's board, which
 * reads as a person standing over a node rather than as one who left — so the
 * absence is the message, and forgetting to send it is invisible locally.
 */

const published: (Point | undefined)[] = [];

/** Per-test wiring behind one const, since the house rule forbids `let`. */
const fixture: {
  host: HTMLDivElement;
  canvas: HTMLCanvasElement;
  detach: () => void;
} = {
  host: document.createElement("div"),
  canvas: document.createElement("canvas"),
  detach: () => {},
};

const move = (target: EventTarget) => {
  target.dispatchEvent(
    new MouseEvent("pointermove", { clientX: 300, clientY: 200, bubbles: true }),
  );
};

beforeEach(() => {
  published.length = 0;
  fixture.host = document.createElement("div");
  fixture.canvas = document.createElement("canvas");
  fixture.host.appendChild(fixture.canvas);
  document.body.appendChild(fixture.host);

  fixture.detach = attachCursorSource({
    host: fixture.host,
    camera: () => DEFAULT_CAMERA,
    publish: (at) => published.push(at),
  });
});

afterEach(() => {
  fixture.detach();
  fixture.host.remove();
});

describe("attachCursorSource", () => {
  it("publishes a world position for a pointer over the canvas", () => {
    move(fixture.canvas);

    expect(published).toHaveLength(1);
    expect(published[0]).toEqual({ x: expect.any(Number), y: expect.any(Number) });
  });

  /**
   * The host also holds the HTML tooltips. A pointer over one of those is over
   * the board as far as its owner is concerned, but not over a board POSITION
   * anybody else should be shown.
   */
  it("publishes nothing locatable for a pointer over an overlay", () => {
    const tooltip = document.createElement("div");
    fixture.host.appendChild(tooltip);

    move(tooltip);

    expect(published).toEqual([undefined]);
  });

  it("says the pointer left when it leaves the host", () => {
    fixture.host.dispatchEvent(new MouseEvent("pointerleave"));

    expect(published).toEqual([undefined]);
  });

  /**
   * Switching tabs fires no `pointerleave` — the pointer just stops moving.
   * Without this your cursor outlives your attention by however long you are
   * away, which is the longest-lived lie presence can tell.
   */
  it("says the pointer left when the tab is hidden", () => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));

    expect(published).toEqual([undefined]);
  });

  it("publishes nothing at all once detached", () => {
    fixture.detach();

    move(fixture.canvas);
    fixture.host.dispatchEvent(new MouseEvent("pointerleave"));

    expect(published).toEqual([]);
  });
});
