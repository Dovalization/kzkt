import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useDelayedFlag } from "@/components/ui/use-delayed-flag";

const DELAY_MS = 150;

describe("a flag that turns on after a delay", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stays off until the delay has passed, and then turns on", () => {
    const { result } = renderHook(() => useDelayedFlag(true, DELAY_MS));

    act(() => {
      vi.advanceTimersByTime(DELAY_MS - 1);
    });
    expect(result.current).toBe(false);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(true);
  });

  it("never turns on for a thing that ends before the delay", () => {
    const { result, rerender } = renderHook(({ isActive }) => useDelayedFlag(isActive, DELAY_MS), {
      initialProps: { isActive: true },
    });

    act(() => {
      vi.advanceTimersByTime(DELAY_MS - 1);
    });
    rerender({ isActive: false });
    act(() => {
      vi.advanceTimersByTime(DELAY_MS * 2);
    });

    expect(result.current).toBe(false);
  });

  it("turns off at once when the thing ends, and waits the full delay for the next one", () => {
    const { result, rerender } = renderHook(({ isActive }) => useDelayedFlag(isActive, DELAY_MS), {
      initialProps: { isActive: true },
    });
    act(() => {
      vi.advanceTimersByTime(DELAY_MS);
    });
    expect(result.current).toBe(true);

    rerender({ isActive: false });
    expect(result.current).toBe(false);

    rerender({ isActive: true });
    act(() => {
      vi.advanceTimersByTime(DELAY_MS - 1);
    });
    expect(result.current).toBe(false);
  });
});
