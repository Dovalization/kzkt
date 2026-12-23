import { describe, expect, it } from "vitest";

import {
  describeRateLimit,
  findClassesAboveTheirLimit,
  formatUtilisationReading,
} from "@/components/canvas/inspector/status";

/**
 * A79: a state word sat beside a figure of load, and nothing said where each state starts.
 * "Healthy 65%" read as 65% healthy.
 */
describe("formatUtilisationReading", () => {
  it("says what the figure is, so it cannot read as a grade", () => {
    expect(formatUtilisationReading(0.65)).toBe("65% utilisation");
  });

  it("keeps the figure on its own side of the component's shed limit", () => {
    // 94.9% utilisation on a component that sheds above 95% is not shedding yet.
    expect(formatUtilisationReading(0.949, 0.95)).toBe("94% utilisation");
  });
});

describe("describeRateLimit", () => {
  it("names a limit for all traffic, and one for each request class", () => {
    expect(describeRateLimit(100)).toBe("Refuses above its rate limit of 100 rps.");
    expect(describeRateLimit({ byRequestClass: { checkout: 10 } })).toBe(
      "Refuses above its rate limit for each request class.",
    );
  });
});

describe("findClassesAboveTheirLimit", () => {
  const requestClasses = [
    { id: "orders", label: "Orders", entryNodeId: "client", traffic: { share: 0.4 } },
    { id: "browse", label: "Browsing", entryNodeId: "client", traffic: { share: 0.6 } },
  ];
  const at = (orders: number, browse: number) => ({
    orders: { offeredRps: orders, throughputRps: orders, errorRate: 0 },
    browse: { offeredRps: browse, throughputRps: browse, errorRate: 0 },
  });

  it("gives each class that arrives above its own limit, what arrives over the limit", () => {
    const limit = { byRequestClass: { orders: 200 }, default: 400 };
    expect(findClassesAboveTheirLimit(limit, at(420, 780), requestClasses)).toEqual([
      { label: "Orders", reading: "420 / 200 rps" },
      { label: "Browsing", reading: "780 / 400 rps" },
    ]);
  });

  it("leaves out a class within its limit, and one with no limit", () => {
    expect(
      findClassesAboveTheirLimit({ byRequestClass: { orders: 200 } }, at(420, 780), requestClasses),
    ).toEqual([{ label: "Orders", reading: "420 / 200 rps" }]);
    expect(
      findClassesAboveTheirLimit({ byRequestClass: { orders: 500 } }, at(420, 780), requestClasses),
    ).toEqual([]);
  });

  it("gives nothing for a limit on all traffic, which the sentence names", () => {
    expect(findClassesAboveTheirLimit(100, at(420, 780), requestClasses)).toEqual([]);
  });
});
