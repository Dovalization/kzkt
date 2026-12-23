import { RULES } from "kzkt/registry/loader";
import { buildWorstFindingBySubject } from "kzkt/simulation/rules/findings-pipeline";

import type { NodeStatus } from "kzkt/primitives";
import type { Finding, NodeState, SolveResult } from "kzkt/simulation/output";

const RULE_BY_ID = new Map(RULES.map((rule) => [rule.id, rule]));

/**
 * A finding explains a node's status when its rule matches a node in that status. The status mark
 * then stands for both, so that one fact has one mark and one panel.
 */
const isExplanationOf = (finding: Finding, status: NodeStatus): boolean => {
  if (status !== "queueing") return false;
  const match = RULE_BY_ID.get(finding.ruleId)?.match;
  if (match?.kind !== "node") return false;

  return [match.where.node?.status].flat().includes(status);
};

export const findStatusExplanation = (
  ranked: readonly Finding[],
  nodeId: string,
  status: NodeStatus,
): Finding | undefined =>
  ranked.find(
    (finding) =>
      finding.subjects.some((subject) => subject.kind === "node" && subject.id === nodeId) &&
      isExplanationOf(finding, status),
  );

/** The findings that take a mark of their own on the board. The Issues panel keeps them all. */
export const listMarkFindings = (
  ranked: readonly Finding[],
  nodes: Readonly<Record<string, NodeState>>,
): Finding[] =>
  ranked.map((finding) => ({
    ...finding,
    subjects: finding.subjects.filter((subject) => {
      const state = subject.kind === "node" ? nodes[subject.id] : undefined;
      return state === undefined || !isExplanationOf(finding, state.status);
    }),
  }));

/** The finding that takes each node's mark on the board. */
export const buildNodeMarks = (
  ranked: readonly Finding[],
  solution: Pick<SolveResult, "nodes">,
): ReadonlyMap<string, Finding> =>
  buildWorstFindingBySubject(listMarkFindings(ranked, solution.nodes), "node");
