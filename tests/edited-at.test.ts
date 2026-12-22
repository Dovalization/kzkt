import { describe, expect, it } from "vitest";

import { formatEditedAt } from "@/components/workspace/edited-at";

const NOW_MS = Date.UTC(2026, 11, 21, 12);
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

describe("when a design was edited", () => {
  it.each([
    [10_000, "just now"],
    [2 * MINUTE_MS, "2 min ago"],
    [59 * MINUTE_MS, "59 min ago"],
    [HOUR_MS, "1 hour ago"],
    [5 * HOUR_MS, "5 hours ago"],
    [30 * HOUR_MS, "yesterday"],
    [18 * DAY_MS, "3 Dec"],
    [400 * DAY_MS, "16 Nov 2025"],
  ])("%d ms before now reads %s", (elapsedMs, expected) => {
    expect(formatEditedAt(NOW_MS - elapsedMs, NOW_MS)).toBe(expected);
  });

  it("reads a time after now as just now", () => {
    expect(formatEditedAt(NOW_MS + MINUTE_MS, NOW_MS)).toBe("just now");
  });
});
