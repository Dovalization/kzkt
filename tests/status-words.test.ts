import { describe, expect, it } from "vitest";

import {
  describeRateLimit,
  formatUtilisationReading,
  stateLimits,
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

describe("stateLimits", () => {
  it("names the component's own shed limit, and saturation", () => {
    expect(stateLimits(0.95)).toBe("Sheds above 95% utilisation, and saturates at 100%.");
  });

  it("names saturation alone where a component sheds nothing before it", () => {
    expect(stateLimits(1)).toBe("Saturates at 100% utilisation.");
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
