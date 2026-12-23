import { describe, expect, it } from "vitest";

import { findStatusExplanation, listMarkFindings } from "@/board/status-explanations";

import type { Finding, NodeState } from "kzkt/simulation/output";

const finding = (ruleId: string, nodeIds: string[]): Finding => ({
  ruleId,
  severity: "warn",
  subjects: nodeIds.map((id) => ({ kind: "node", id })),
  title: ruleId,
  message: `${ruleId} message`,
  meaning: "",
  howToFix: "",
});

const nodes = {
  full: { status: "queueing" },
  quiet: { status: "healthy" },
} as unknown as Record<string, NodeState>;

const POOL = finding("service.thread-pool-full-utilisation-low", ["full", "quiet"]);

describe("a finding that explains a node's status", () => {
  it("takes no mark of its own on the node in that status, and keeps its other marks", () => {
    const [marked] = listMarkFindings([POOL], nodes);

    expect(marked?.subjects).toEqual([{ kind: "node", id: "quiet" }]);
  });

  it("is what that node's status mark says", () => {
    expect(findStatusExplanation([POOL], "full", "queueing")).toBe(POOL);
    expect(findStatusExplanation([POOL], "quiet", "healthy")).toBeUndefined();
  });

  it("leaves a finding whose rule matches no status with its mark", () => {
    const other = finding("cache.single-instance", ["full"]);

    expect(listMarkFindings([other], nodes)[0]?.subjects).toHaveLength(1);
  });
});
