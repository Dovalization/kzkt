import { describe, expect, it } from "vitest";

import { findStatusExplanation, listMarkIssues } from "@/board/status-explanations";

import type { Issue, NodeState } from "kzkt/simulation/output";

const issue = (ruleId: string, nodeIds: string[]): Issue => ({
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

const POOL = issue("service.thread-pool-full", ["full", "quiet"]);

describe("an issue that explains a node's status", () => {
  it("takes no mark of its own on the node in that status, and keeps its other marks", () => {
    const [marked] = listMarkIssues([POOL], nodes);

    expect(marked?.subjects).toEqual([{ kind: "node", id: "quiet" }]);
  });

  it("is what that node's status mark says", () => {
    expect(findStatusExplanation([POOL], "full", "queueing")).toBe(POOL);
    expect(findStatusExplanation([POOL], "quiet", "healthy")).toBeUndefined();
  });

  it("leaves an issue whose rule matches no status with its mark", () => {
    const other = issue("datastore.too-small-without-its-cache", ["full"]);

    expect(listMarkIssues([other], nodes)[0]?.subjects).toHaveLength(1);
  });
});
