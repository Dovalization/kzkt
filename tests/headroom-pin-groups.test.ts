import { describe, expect, it } from "vitest";

import { buildPinGroups, buildPinTag } from "@/components/canvas/headroom-pin-groups";

import type { BreakingPoint } from "kzkt/simulation/traffic-sweep";

const buildPoint = (nodeId: string, atTrafficFactor: number): BreakingPoint => ({
  nodeId,
  atTrafficFactor,
  status: "saturated",
  utilisation: 1,
  offeredRps: 1000,
});

const readName = (point: BreakingPoint): string => point.nodeId;

describe("buildPinGroups", () => {
  it("keeps points more than half a multiple apart as separate groups, nearest first", () => {
    const groups = buildPinGroups([buildPoint("b", 6), buildPoint("a", 4.25)]);

    expect(groups.map((group) => group.map(readName))).toEqual([["a"], ["b"]]);
  });

  it("joins points at one factor and points within half a multiple", () => {
    const groups = buildPinGroups([
      buildPoint("a", 4.25),
      buildPoint("b", 4.25),
      buildPoint("c", 4.75),
    ]);

    expect(groups.map((group) => group.map(readName))).toEqual([["a", "b", "c"]]);
  });

  it("does not join points more than half a multiple apart", () => {
    const groups = buildPinGroups([buildPoint("a", 4), buildPoint("b", 4.75)]);

    expect(groups).toHaveLength(2);
  });

  it("chains: each point is near the last one in its group", () => {
    const groups = buildPinGroups([buildPoint("a", 4), buildPoint("b", 4.5), buildPoint("c", 5)]);

    expect(groups).toHaveLength(1);
  });

  it("gives no groups for no points", () => {
    expect(buildPinGroups([])).toEqual([]);
  });
});

describe("buildPinTag", () => {
  it("names one node after its factor", () => {
    expect(buildPinTag([buildPoint("Order ledger", 4.25)], readName)).toBe("4.25× · Order ledger");
  });

  it("names the nodes of a tie after the one factor", () => {
    const tie = [buildPoint("Order ledger", 4.25), buildPoint("Checkout API", 4.25)];

    expect(buildPinTag(tie, readName)).toBe("4.25× · Order ledger, Checkout API");
  });

  it("gives each node its own factor when the factors differ", () => {
    const near = [buildPoint("Order ledger", 4.25), buildPoint("Checkout API", 4.5)];

    expect(buildPinTag(near, readName)).toBe("4.25× Order ledger, 4.5× Checkout API");
  });

  it("names two entries and counts the rest", () => {
    const crowd = ["a", "b", "c", "d"].map((nodeId) => buildPoint(nodeId, 3));

    expect(buildPinTag(crowd, readName)).toBe("3× · a, b +2 more");
  });
});
