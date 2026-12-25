import { getNodeDisplayName } from "kzkt/design/display-name";
import { isAwaited } from "kzkt/simulation/solver/edge";

import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Finding } from "kzkt/simulation/output";

/** A node on a loop whose load never settles, or a node whose wait includes one. */
export type Unsettled = "loop" | "waits";

export const NEVER_SETTLES_RULE_ID = "solve.did-not-converge";

/**
 * The nodes whose figures have no end value: the loop the solver names, and every node that waits
 * on it through calls it awaits. Their load still has a figure, because it is what arrives.
 */
export const findUnsettledNodes = (
  edges: Design["edges"],
  findings: readonly Finding[],
): ReadonlyMap<string, Unsettled> => {
  const loopNodeIds = findings
    .filter((finding) => finding.ruleId === NEVER_SETTLES_RULE_ID)
    .flatMap((finding) => finding.subjects)
    .flatMap((subject) => (subject.kind === "node" ? [subject.id] : []));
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

/** Why a figure shows "—": "No figure: load never settles at Billing and Webhooks." */
export const formatNoEndValue = (
  unsettled: ReadonlyMap<string, Unsettled>,
  design: Pick<Design, "nodes">,
  components: ReadonlyMap<string, ComponentDefinition>,
): string => {
  const names = [...unsettled]
    .filter(([, kind]) => kind === "loop")
    .map(([nodeId]) => getNodeDisplayName(nodeId, design, components));
  const leading = names.slice(0, -1);
  const last = names.at(-1) ?? "";
  const list = leading.length === 0 ? last : `${leading.join(", ")} and ${last}`;
  return `No figure: load never settles at ${list}.`;
};
