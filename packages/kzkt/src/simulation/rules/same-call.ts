import { toCanonicalJson } from "kzkt/design/canonical-form";

import {
  getRequestClassValue,
  getRequestClassValueOr,
  getTimeoutMs,
} from "../solver/by-request-class";
import { isAwaited } from "../solver/edge";

import type { Design, Edge } from "kzkt/design/design";

/** The shares that a user splits a call into can add up to this and still be one call. */
const ONE_CALL_SHARE = 1.0001;

const toCallKind = (edge: Edge): "sync" | "async" | "awaited" => {
  if (edge.mode === "sync") return "sync";
  return isAwaited(edge) ? "awaited" : "async";
};

/** All that says which call an edge makes. A port does not: no component has two on one side. */
const toCallKey = (edge: Edge, requestClassIds: readonly string[]): string =>
  toCanonicalJson({
    from: edge.from.nodeId,
    to: edge.to.nodeId,
    kind: toCallKind(edge),
    requestClasses: requestClassIds.map((requestClassId) => ({
      id: requestClassId,
      fanout: getRequestClassValueOr<number>(edge.fanout, requestClassId, 1),
      trafficShare: getRequestClassValueOr<number>(edge.trafficShare, requestClassId, 1),
      timeoutMs: getTimeoutMs(edge.timeoutMs, requestClassId),
      retry: getRequestClassValue(edge.retry, requestClassId),
    })),
    networkMs: edge.networkMs ?? 0,
    circuitBreaker: edge.circuitBreaker,
    fallback: edge.fallback ?? "none",
    label: edge.label,
  });

/**
 * The edges that make the same call as another one, for `EdgePredicate.repeatsCall`.
 *
 * Two edges make the same call where the call is the same for each request class that reaches
 * them. A setting that differs says that the user means two calls, and so does a label. Two edges
 * whose shares add up to one call are a split, and the target gets that call once.
 */
export const findRepeatedCallEdgeIds = (
  design: Design,
  requestClassesReaching: ReadonlyMap<string, ReadonlySet<string>>,
): ReadonlySet<string> => {
  const edgesByCall = design.edges.reduce<Map<string, Edge[]>>((byCall, edge) => {
    const requestClassIds = [...(requestClassesReaching.get(edge.id) ?? [])].sort();
    if (requestClassIds.length === 0) return byCall;

    const callKey = toCallKey(edge, requestClassIds);
    return byCall.set(callKey, [...(byCall.get(callKey) ?? []), edge]);
  }, new Map());

  const repeated = [...edgesByCall.values()].filter((edges) => {
    const [first] = edges;
    if (!first || edges.length < 2) return false;
    return [...(requestClassesReaching.get(first.id) ?? [])].some(
      (requestClassId) =>
        edges.length * getRequestClassValueOr<number>(first.trafficShare, requestClassId, 1) >
        ONE_CALL_SHARE,
    );
  });
  return new Set(repeated.flat().map((edge) => edge.id));
};
