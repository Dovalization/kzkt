/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";

import { isOpeningOnTime } from "@/components/landing/opening-decision";

describe("the opening's decision", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("starts the film early in a load, and not once the page would already show", () => {
    vi.spyOn(performance, "now").mockReturnValue(1200);
    expect(isOpeningOnTime()).toBe(true);
    vi.spyOn(performance, "now").mockReturnValue(5200);
    expect(isOpeningOnTime()).toBe(false);
  });

  it("stores nothing when it is too late, so a quicker visit still gets the film", () => {
    vi.spyOn(performance, "now").mockReturnValue(5200);
    expect(isOpeningOnTime()).toBe(false);
    expect(window.localStorage.length).toBe(0);
  });
});
