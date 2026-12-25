import { describe, expect, it } from "vitest";

import { describeChangedAt, formatChangedAt } from "@/shared/lib/dates";

/** Wednesday 23 December 2026, 10:00 in the time zone of the test. */
const NOW_MS = new Date(2026, 11, 23, 10).getTime();
const at = (month: number, day: number, hour: number, minute = 0): number =>
  new Date(2026, month - 1, day, hour, minute).getTime();

describe("when a design last changed", () => {
  it.each([
    [NOW_MS - 10_000, "Just now"],
    [at(12, 23, 9, 55), "5 min ago"],
    [at(12, 23, 9), "1 hour ago"],
    [at(12, 23, 1), "9 hours ago"],
    [at(12, 22, 23, 30), "Yesterday"],
    // Monday read on Wednesday is two days, though less than 48 hours passed.
    [at(12, 21, 11), "2 days ago"],
    [at(12, 17, 11), "6 days ago"],
    [at(12, 16, 11), "16 Dec"],
    [new Date(2025, 10, 16).getTime(), "16 Nov 2025"],
  ])("%d reads %s", (changedAtMs, expected) => {
    expect(formatChangedAt(changedAtMs, NOW_MS)).toBe(expected);
  });

  it("says minutes across midnight, under an hour", () => {
    expect(formatChangedAt(at(12, 22, 23, 50), at(12, 23, 0, 10))).toBe("20 min ago");
  });

  it("reads a time after now as just now", () => {
    expect(formatChangedAt(NOW_MS + 60_000, NOW_MS)).toBe("Just now");
  });

  it("names the day in full and the time in its note", () => {
    expect(describeChangedAt(at(12, 20, 16, 5), NOW_MS)).toBe("Last changed 20 December, 16:05");
    expect(describeChangedAt(new Date(2025, 10, 16, 9).getTime(), NOW_MS)).toBe(
      "Last changed 16 November 2025, 09:00",
    );
  });
});
