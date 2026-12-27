import { isAwaited } from "kzkt/simulation/solver/edge";

import type { Design } from "kzkt/design/design";
import type { Finding } from "kzkt/simulation/output";

/** A node on a cycle whose load never settles, or a node whose wait includes one. */
export type Unsettled = "loop" | "waits";

export const NEVER_SETTLES_RULE_ID = "solve.did-not-converge";

/** The nodes of the cycle that the solve names when its load never settles. */
export const findNeverSettlingNodeIds = (findings: readonly Finding[]): readonly string[] =>
  findings
    .filter((finding) => finding.ruleId === NEVER_SETTLES_RULE_ID)
    .flatMap((finding) => finding.subjects)
    .flatMap((subject) => (subject.kind === "node" ? [subject.id] : []));

/**
 * The nodes whose figures have no end value: the cycle the solver names, and every node that waits
 * on it through calls it awaits. Their load still has a figure, because it is what arrives.
 */
export const findUnsettledNodes = (
  edges: Design["edges"],
  findings: readonly Finding[],
): ReadonlyMap<string, Unsettled> => {
  const loopNodeIds = findNeverSettlingNodeIds(findings);
  const unsettled = new Map<string, Unsettled>(loopNodeIds.map((nodeId) => [nodeId, "loop"]));
  const awaitedEdges = edges.filter(isAwaited);

  const markCallers = (nodeId: string): void => {
    for (const edge of awaitedEdges) {
      if (edge.to.nodeId !== nodeId || unsettled.has(edge.from.nodeId)) continue;
      unsettled.set(edge.from.nodeId, "waits");
      markCallers(edge.from.nodeId);
    }
  };
  for (const nodeId of loopNodeIds) markCallers(nodeId);

  return unsettled;
};
