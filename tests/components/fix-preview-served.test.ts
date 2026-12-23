import { describe, expect, it } from "vitest";

import { formatServedChange } from "@/components/canvas/fix-figures";

describe("formatServedChange", () => {
  it("keeps the compact form when it already tells the two rates apart", () => {
    expect(formatServedChange(1200, 900)).toBe("1.2k → 900");
  });

  it("prints whole requests when the compact form would read the same", () => {
    expect(formatServedChange(1234.4, 1226.2)).toBe("1234 → 1226");
  });

  it("adds decimals only as far as it takes to show the drop", () => {
    expect(formatServedChange(1200.4, 1200.1)).toBe("1200.4 → 1200.1");
    expect(formatServedChange(1200.04, 1200.01)).toBe("1200.04 → 1200.01");
  });

  it("stays compact when the two rates agree to the last printed decimal", () => {
    expect(formatServedChange(1200.0041, 1200.0039)).toBe("1.2k → 1.2k");
  });
});
