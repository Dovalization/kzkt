import { describe, expect, it } from "vitest";

import { getQuietWayOut, getStatusWayOut } from "@/components/canvas/inspector/status-way-out";

describe("what a status says by itself", () => {
  it.each([
    [{ status: "limited", rateLimitRps: 800, shedAbove: 1 }, "refuses above 800 rps"],
    [
      {
        status: "limited",
        rateLimitRps: { byRequestClass: { reads: 400 }, default: 800 },
        shedAbove: 1,
      },
      "refuses above its limits",
    ],
    [{ status: "limited", rateLimitRps: undefined, shedAbove: 1 }, "refuses above its limits"],
    [{ status: "shedding", rateLimitRps: undefined, shedAbove: 0.9 }, "refuses above 90%"],
    [{ status: "down", rateLimitRps: undefined, shedAbove: 1 }, "no replicas running"],
  ] as const)("is %o: %s", (input, words) => {
    expect(getStatusWayOut(input)).toBe(words);
  });

  it.each(["healthy", "queueing", "saturated", "idle"] as const)("is nothing when %s", (status) => {
    expect(getStatusWayOut({ status, rateLimitRps: undefined, shedAbove: 0.9 })).toBeUndefined();
  });

  it("is over its capacity for a saturated node with no issue, and no issues for the rest", () => {
    expect(getQuietWayOut("saturated")).toBe("over its capacity");
    expect(getQuietWayOut("healthy")).toBe("no issues");
  });
});
