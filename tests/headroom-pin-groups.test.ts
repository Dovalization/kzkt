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
  const entry = (name: string, factor?: string) => ({ nodeId: name, name, factor });

  it("names one node after its factor", () => {
    expect(buildPinTag([buildPoint("Order ledger", 4.25)], readName)).toEqual({
      sharedFactor: "4.25×",
      entries: [entry("Order ledger")],
      hiddenCount: 0,
    });
  });

  it("names the nodes of a tie after the one factor", () => {
    const tie = [buildPoint("Order ledger", 4.25), buildPoint("Checkout API", 4.25)];

    expect(buildPinTag(tie, readName)).toMatchObject({
      sharedFactor: "4.25×",
      entries: [entry("Order ledger"), entry("Checkout API")],
    });
  });

  it("gives each node its own factor when the factors differ", () => {
    const near = [buildPoint("Order ledger", 4.25), buildPoint("Checkout API", 4.5)];

    expect(buildPinTag(near, readName)).toMatchObject({
      sharedFactor: undefined,
      entries: [entry("Order ledger", "4.25×"), entry("Checkout API", "4.5×")],
    });
  });

  it("names two entries and counts the rest", () => {
    const crowd = ["a", "b", "c", "d"].map((nodeId) => buildPoint(nodeId, 3));

    expect(buildPinTag(crowd, readName)).toMatchObject({
      entries: [entry("a"), entry("b")],
      hiddenCount: 2,
    });
  });
});
