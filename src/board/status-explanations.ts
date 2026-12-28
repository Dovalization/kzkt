import { RULES } from "kzkt/registry/loader";
import { buildWorstIssueBySubject } from "kzkt/simulation/rules/findings-pipeline";

import type { NodeStatus } from "kzkt/primitives";
import type { Issue, NodeState, SolveResult } from "kzkt/simulation/output";

const RULE_BY_ID = new Map(RULES.map((rule) => [rule.id, rule]));

/**
 * An issue explains a node's status when its rule matches a node in that status. The status mark
 * then stands for both, so that one fact has one mark and one panel.
 */
const isExplanationOf = (issue: Issue, status: NodeStatus): boolean => {
  if (status !== "queueing") return false;
  const match = RULE_BY_ID.get(issue.ruleId)?.match;
  if (match?.kind !== "node") return false;

  return [match.where.node?.status].flat().includes(status);
};

export const findStatusExplanation = (
  ranked: readonly Issue[],
  nodeId: string,
  status: NodeStatus,
): Issue | undefined =>
  ranked.find(
    (issue) =>
      issue.subjects.some((subject) => subject.kind === "node" && subject.id === nodeId) &&
      isExplanationOf(issue, status),
  );

/** The issues that take a mark of their own on the board. The Issues panel keeps them all. */
export const listMarkIssues = (
  ranked: readonly Issue[],
  nodes: Readonly<Record<string, NodeState>>,
): Issue[] =>
  ranked.map((issue) => ({
    ...issue,
    subjects: issue.subjects.filter((subject) => {
      const state = subject.kind === "node" ? nodes[subject.id] : undefined;
      return state === undefined || !isExplanationOf(issue, state.status);
    }),
  }));

/** The issue that takes each node's mark on the board. */
export const buildNodeMarks = (
  ranked: readonly Issue[],
  solution: Pick<SolveResult, "nodes">,
): ReadonlyMap<string, Issue> =>
  buildWorstIssueBySubject(listMarkIssues(ranked, solution.nodes), "node");
