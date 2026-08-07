import { dependencyMappingFor } from "./component-mapping";
import { invocationCountsFor } from "./edges";

import type { OtelSpan } from "./trace";

/**
 * Datastore/queue nodes and the edges into them, inferred from CLIENT span
 * attributes rather than from a call's parent — the structural difference
 * from `edges.ts`: a service-to-service edge is read off two spans (a parent
 * and a child in different services), where a dependency edge is read off
 * ONE span's own attributes, because the datastore or broker on the other
 * end usually emits no span of its own (Postgres doesn't speak OTel).
 */

export interface InferredDependency {
  /** Stable identity for this specific target — (system, target name) — so
   *  two different Postgres instances don't collapse into one node. */
  key: string;
  system: string;
  targetName: string | undefined;
  componentId: string;
}

export interface DependencyEdge {
  from: string;
  /** Matches an `InferredDependency.key`, not a service name. */
  to: string;
  /** Same measured ratio `edges.ts`'s `InferredEdge.fanout` is — calls to
   *  this dependency per invocation of `from`. */
  fanout: number;
}

export interface InferDependenciesResult {
  /** Only recognized dependencies — an unrecognized one has no node to be,
   *  and is named in `skipped` instead (invariant 9: never an eighth
   *  archetype). */
  dependencies: InferredDependency[];
  edges: DependencyEdge[];
  /** Every unrecognized `db.system`/`messaging.system` value seen, each
   *  named once regardless of how many spans claimed it. */
  skipped: string[];
}

const DB_TARGET_NAME_ATTRIBUTES = ["server.address", "net.peer.name"];
const MESSAGING_TARGET_NAME_ATTRIBUTE = "messaging.destination.name";

/**
 * Which specific instance a dependency call names — a hostname for a
 * database, a topic or queue name for messaging. Absent is a real, common
 * case (not every call site sets it), not a parse failure — a dependency
 * with no target name still gets a node, just one keyed on `system` alone,
 * per `dependencyKey` below.
 */
const targetNameFor = (attributes: Readonly<Record<string, string>>): string | undefined =>
  DB_TARGET_NAME_ATTRIBUTES.map((key) => attributes[key]).find((value) => value !== undefined) ??
  attributes[MESSAGING_TARGET_NAME_ATTRIBUTE];

const dependencyKey = (system: string, targetName: string | undefined): string =>
  targetName ? `${system}:${targetName}` : system;

/**
 * Every datastore/queue dependency this trace batch names, the edges into
 * each, and what this pipeline couldn't place.
 *
 * The fanout denominator is `invocationCountsFor` — the identical count
 * `inferEdges` divides by for service-to-service calls, applied here to
 * service→dependency ones instead. A dependency call is exactly as much "a
 * call this service made" as a call to another service is; the only
 * difference is which side of the call has a span.
 *
 * The denominator is never zero here for the same reason it never is in
 * `inferEdges`, not a new argument: a span `s` that names a dependency
 * belongs to some service, and `invocationCountsFor` either counts `s`
 * directly (no same-service parent) or, if `s` has one, counts whichever
 * span its same-service parent chain grounds out at — a finite chain that
 * can only end at a root span, an unresolvable-parent span, or a
 * cross-service-parent span, every one of which counts as an invocation of
 * that same service. So the service on the calling end of a dependency edge
 * always has at least one counted invocation before that edge can exist.
 */
export function inferDependencies(spans: readonly OtelSpan[]): InferDependenciesResult {
  const invocationCounts = invocationCountsFor(spans);

  const dependenciesByKey = new Map<string, InferredDependency>();
  const callCounts = new Map<string, number>();
  const skipped = new Set<string>();

  spans.forEach((span) => {
    const mapping = dependencyMappingFor(span.attributes);
    if (!mapping) return;

    if (mapping.componentId === undefined) {
      skipped.add(mapping.system);
      return;
    }

    const targetName = targetNameFor(span.attributes);
    const key = dependencyKey(mapping.system, targetName);

    if (!dependenciesByKey.has(key)) {
      dependenciesByKey.set(key, {
        key,
        system: mapping.system,
        targetName,
        componentId: mapping.componentId,
      });
    }

    const edgeKey = `${span.serviceName}->${key}`;
    callCounts.set(edgeKey, (callCounts.get(edgeKey) ?? 0) + 1);
  });

  const edges = [...callCounts.entries()].map(([edgeKey, count]) => {
    const [from = "", to = ""] = edgeKey.split("->");

    const callerInvocations = invocationCounts.get(from);
    if (callerInvocations === undefined) {
      // Same non-null-assertion avoidance as `edges.ts`'s `inferEdges`, on
      // the proof stated above this function — a missing count here means
      // that proof broke, not that this is a real, reachable case to fall
      // back on silently.
      throw new Error(
        `inferDependencies: "${from}" has a call count but no counted invocation of it`,
      );
    }

    return { from, to, fanout: count / callerInvocations };
  });

  return { dependencies: [...dependenciesByKey.values()], edges, skipped: [...skipped] };
}
