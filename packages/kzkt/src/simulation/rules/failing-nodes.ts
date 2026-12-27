import { isAwaited } from "kzkt/simulation/solver/edge";

import type { Design, Edge } from "kzkt/design/design";
import type { Rule } from "kzkt/registry/rule";
import type { Finding, SolveResult } from "kzkt/simulation/output";

/**
 * The share of the calls on an edge that fail, from which the edge passes a failure up. Above each
 * default error rate of a component, so a call that fails only by that rate is not followed.
 */
const FAILING_CALL_SHARE = 0.001;

/**
 * A node that fails only because of a node below it gets no issue of its own: the issue at the
 * cause lists it. The walk follows the calls that a node waits on and that fail, down to the first
 * call or node that has an issue which explains a failure.
 */
export const attachFailingNodes = (
  findings: readonly Finding[],
  design: Design,
  solution: SolveResult,
  rules: readonly Rule[],
): Finding[] => {
  const explaining = new Set(rules.filter((rule) => rule.explainsFailures).map((rule) => rule.id));
  const errors = findings.filter(
    (finding) => finding.severity === "error" || explaining.has(finding.ruleId),
  );
  const findCause = (kind: "node" | "edge", id: string): Finding | undefined =>
    errors.find((finding) =>
      finding.subjects.some((subject) => subject.kind === kind && subject.id === id),
    );
  const getFailingShare = (edge: Edge): number => solution.edges[edge.id]?.errorRate ?? 0;

  const findCauses = (nodeId: string, seen: Set<string>): Finding[] =>
    design.edges
      .filter((edge) => edge.from.nodeId === nodeId && isAwaited(edge) && getFailingShare(edge) > 0)
      .flatMap((edge) => {
        // A call with an issue of its own is the cause at any share: many calls of a rare failure
        // add up.
        const onCall = findCause("edge", edge.id);
        if (onCall) return [onCall];
        if (getFailingShare(edge) < FAILING_CALL_SHARE) return [];

        const cause = findCause("node", edge.to.nodeId);
        if (cause) return [cause];
        if (seen.has(edge.to.nodeId)) return [];

        seen.add(edge.to.nodeId);
        return findCauses(edge.to.nodeId, seen);
      });

  // A node that a retry storm alone holds full is failing because of the calls into it.
  const findStormCauses = (nodeId: string): Finding[] =>
    design.edges
      .filter(
        (edge) => edge.to.nodeId === nodeId && solution.edges[edge.id]?.retryStorm === "storm",
      )
      .flatMap((edge) => findCause("edge", edge.id) ?? []);

  const listed = design.nodes
    .filter((node) => !findCause("node", node.id))
    .flatMap((node) => {
      const state = solution.nodes[node.id];
      if (state?.isHeldByStorm)
        return [{ nodeId: node.id, causes: new Set(findStormCauses(node.id)) }];
      if (state?.status !== "failing") return [];
      return [{ nodeId: node.id, causes: new Set(findCauses(node.id, new Set([node.id]))) }];
    });

  return findings.map((finding) => {
    const alsoFailing = listed
      .filter(({ causes }) => causes.has(finding))
      .map((each) => each.nodeId);
    return alsoFailing.length === 0 ? finding : { ...finding, alsoFailing };
  });
};
