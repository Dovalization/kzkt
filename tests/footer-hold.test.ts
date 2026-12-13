import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFooterHold, FOOTER_HOLD_MS } from "@/board/interaction/footer-hold";

describe("the footer hold", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const buildHold = () => {
    const published: ReadonlySet<string>[] = [];
    const hold = createFooterHold((open) => published.push(open));
    const isOpen = () => published.at(-1)?.has("api") === true;
    return { hold, published, isOpen };
  };

  it("opens the moment a badge appears", () => {
    const { hold, isOpen } = buildHold();

    hold.recordNodesWithBadges(new Set(["api"]));

    expect(isOpen()).toBe(true);
  });

  it("stays open for the hold after the last badge goes, then shuts", () => {
    const { hold, isOpen } = buildHold();
    hold.recordNodesWithBadges(new Set(["api"]));
    hold.recordNodesWithBadges(new Set());

    vi.advanceTimersByTime(FOOTER_HOLD_MS - 1);
    expect(isOpen()).toBe(true);

    vi.advanceTimersByTime(1);
    expect(isOpen()).toBe(false);
  });

  it("starts the hold again when a badge comes back and goes within it", () => {
    const { hold, isOpen } = buildHold();
    hold.recordNodesWithBadges(new Set(["api"]));
    hold.recordNodesWithBadges(new Set());
    vi.advanceTimersByTime(FOOTER_HOLD_MS - 100);

    hold.recordNodesWithBadges(new Set(["api"]));
    hold.recordNodesWithBadges(new Set());
    // Past where the first hold would have ended.
    vi.advanceTimersByTime(200);
    expect(isOpen()).toBe(true);

    vi.advanceTimersByTime(FOOTER_HOLD_MS - 200);
    expect(isOpen()).toBe(false);
  });

  it("does not restart the hold when a solve without the badge arrives during it", () => {
    const { hold, isOpen } = buildHold();
    hold.recordNodesWithBadges(new Set(["api"]));
    hold.recordNodesWithBadges(new Set());
    vi.advanceTimersByTime(FOOTER_HOLD_MS - 100);

    hold.recordNodesWithBadges(new Set());
    vi.advanceTimersByTime(100);

    expect(isOpen()).toBe(false);
  });

  it("publishes only when the open set changes", () => {
    const { hold, published } = buildHold();
    hold.recordNodesWithBadges(new Set(["api"]));
    hold.recordNodesWithBadges(new Set(["api"]));

    expect(published).toHaveLength(1);
  });

  it("shuts nothing once disposed", () => {
    const { hold, published } = buildHold();
    hold.recordNodesWithBadges(new Set(["api"]));
    hold.recordNodesWithBadges(new Set());
    hold.stop();

    vi.advanceTimersByTime(FOOTER_HOLD_MS * 2);

    expect(published).toHaveLength(1);
  });
});
