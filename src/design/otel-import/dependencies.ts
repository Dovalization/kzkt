import { dependencyMappingFor } from "./component-mapping";
import { invocationCountsFor } from "./edges";

import type { OtelSpan } from "./trace";

/**
 * Datastore and queue nodes, and the edges into them. The structural
 * difference from `edges.ts`: a service-to-service edge is read off TWO spans,
 * where a dependency edge is read off ONE span's own attributes, because the
 * thing on the other end usually emits no span at all.
 */

export interface InferredDependency {
  /** (system, target name), so two Postgres instances stay two nodes. */
  key: string;
  system: string;
  targetName: string | undefined;
  componentId: string;
}

export interface DependencyEdge {
  from: string;
  /** Matches an `InferredDependency.key`, not a service name. */
  to: string;
  /** Calls to this dependency per invocation of `from`. */
  fanout: number;
}

export interface InferDependenciesResult {
  /** Recognised ones only; the rest are named in `skipped`. */
  dependencies: InferredDependency[];
  edges: DependencyEdge[];
  /** Each unrecognised value once, however many spans claimed it. */
  skipped: string[];
}

const DB_TARGET_NAME_ATTRIBUTES = ["server.address", "net.peer.name"];
const MESSAGING_TARGET_NAME_ATTRIBUTE = "messaging.destination.name";

/**
 * Which instance a dependency call names — a hostname, or a topic for
 * messaging. Absent is common rather than a parse failure: the dependency
 * still gets a node, keyed on `system` alone.
 */
const targetNameFor = (attributes: Readonly<Record<string, string>>): string | undefined =>
  DB_TARGET_NAME_ATTRIBUTES.map((key) => attributes[key]).find((value) => value !== undefined) ??
  attributes[MESSAGING_TARGET_NAME_ATTRIBUTE];

const dependencyKey = (system: string, targetName: string | undefined): string =>
  targetName ? `${system}:${targetName}` : system;

/**
 * Every datastore and queue dependency this batch names, the edges into each,
 * and what could not be placed. The fanout denominator is the same
 * `invocationCountsFor` count `inferEdges` divides by.
 *
 * That denominator is never missing: a span naming a dependency belongs to some
 * service, and `invocationCountsFor` counts either that span or whichever one
 * its same-service parent chain grounds out at — a finite chain ending at a
 * root, unresolvable, or cross-service parent, each of which counts as an
 * invocation. So the calling service always has one before the edge can exist.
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
      // A missing count means the argument above this function broke, not
      // that this is a reachable case to fall back on silently.
      throw new Error(
        `inferDependencies: "${from}" has a call count but no counted invocation of it`,
      );
    }

    return { from, to, fanout: count / callerInvocations };
  });

  return { dependencies: [...dependenciesByKey.values()], edges, skipped: [...skipped] };
}
