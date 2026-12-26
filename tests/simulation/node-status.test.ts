import {
  FAILING_ERROR_SHARE,
  isFailing,
  isWorseStatus,
  NODE_STATUS_ORDER,
  toNodeStatus,
} from "kzkt/simulation/node-status";
import { describe, expect, it } from "vitest";

import type { LoadStatus, NodeStatus } from "kzkt/primitives";

const FAILING_RATE = 0.2;

describe("isFailing", () => {
  it("is the floor, inclusive — the badge and the caption ask the same question", () => {
    expect(isFailing({ errorRate: FAILING_ERROR_SHARE })).toBe(true);
    expect(isFailing({ errorRate: FAILING_ERROR_SHARE - 1e-9 })).toBe(false);
  });

  it("ignores the baseline every healthy component carries", () => {
    expect(isFailing({ errorRate: 0.001 })).toBe(false);
  });
});

describe("the node status", () => {
  it("is the load status when nothing else holds", () => {
    for (const loadStatus of NODE_STATUS_ORDER.filter(
      (status): status is LoadStatus => status !== "failing" && status !== "unconverged",
    )) {
      expect(toNodeStatus({ loadStatus, errorRate: 0, isUnconverged: false })).toBe(loadStatus);
    }
  });

  it.each<[LoadStatus, NodeStatus]>([
    ["healthy", "failing"],
    ["idle", "failing"],
    ["queueing", "queueing"],
    ["limited", "limited"],
    ["shedding", "shedding"],
    ["saturated", "saturated"],
    ["down", "down"],
  ])(
    "with errors from below, a %s node shows %s: a limit at the node itself comes first",
    (loadStatus, expected) => {
      expect(toNodeStatus({ loadStatus, errorRate: FAILING_RATE, isUnconverged: false })).toBe(
        expected,
      );
    },
  );

  it.each<[LoadStatus, NodeStatus]>([
    ["healthy", "unconverged"],
    ["saturated", "unconverged"],
    ["queueing", "unconverged"],
    ["down", "down"],
  ])(
    "on a cycle that never settles, a %s node shows %s: a node with no replicas is not there at all",
    (loadStatus, expected) => {
      expect(toNodeStatus({ loadStatus, errorRate: FAILING_RATE, isUnconverged: true })).toBe(
        expected,
      );
    },
  );
});

describe("a worse status", () => {
  it("is earlier in the order", () => {
    expect(isWorseStatus("healthy", "failing")).toBe(true);
    expect(isWorseStatus("failing", "queueing")).toBe(true);
    expect(isWorseStatus("saturated", "unconverged")).toBe(true);
    expect(isWorseStatus("shedding", "limited")).toBe(false);
  });

  it("is never one of the two quiet statuses", () => {
    expect(isWorseStatus("healthy", "idle")).toBe(false);
    expect(isWorseStatus("idle", "healthy")).toBe(false);
  });
});
