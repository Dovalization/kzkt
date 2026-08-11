import { DEFAULT_SERVICE_COMPONENT_ID } from "./component-mapping";
import { inferDependencies } from "./dependencies";
import { entryServiceFor, inferEdges } from "./edges";
import { parseTraces } from "./trace";

import type { DependencyEdge, InferredDependency } from "./dependencies";
import type { InferredEdge } from "./edges";
import type { Design, Edge, NodeInstance } from "@/design/design";

/**
 * A `Design` built from an OTLP trace export — the same
 * `(idFactory, now, source) => result` shape `createImportedDesign`
 * (`kubernetes-import/`) already has, pure, client-safe, no store, no auth.
 * `docs/MILESTONE-10.md` has the full design; this is the assembly step
 * everything else in `otel-import/` was built to feed.
 */
export interface OtelImportedDesign {
  design: Design;
  /**
   * Every unrecognized `db.system`/`messaging.system` value this batch
   * named, as the bare value itself (`"some-future-database"`) — never a
   * `kind/name` the way Kubernetes import reports one, because a span has no
   * such identity, only the raw value that didn't match anything.
   * `dependencyMappingFor` doesn't say which of the two attributes matched,
   * so there's no key to prefix this with either.
   */
  skipped: string[];
}

const CLIENT_COMPONENT_ID = "traffic.client";
const PASS_THROUGH_FANOUT = { bySegment: { default: 1 } };

const measuredEdge = (
  idFactory: () => string,
  now: () => string,
  fromNodeId: string,
  toNodeId: string,
  fanout: number,
): Edge => ({
  id: idFactory(),
  from: { node: fromNodeId },
  to: { node: toNodeId },
  mode: "sync",
  fanout: { bySegment: { default: fanout } },
  // The schema's first `measured` provenance entry (`docs/MILESTONE-10.md`) —
  // every other imported field to date, Kubernetes' replica counts
  // included, has been `derived`, never observed directly.
  provenance: { fanout: { source: "measured", createdAt: now() } },
});

const passThroughEdge = (idFactory: () => string, fromNodeId: string, toNodeId: string): Edge => ({
  id: idFactory(),
  from: { node: fromNodeId },
  to: { node: toNodeId },
  mode: "sync",
  fanout: PASS_THROUGH_FANOUT,
});

const serviceNode = (idFactory: () => string, serviceName: string): NodeInstance => ({
  id: idFactory(),
  component: DEFAULT_SERVICE_COMPONENT_ID,
  // No signal in a trace says how many replicas serve a request — honest
  // where Kubernetes' `spec.replicas` was a fact, not this pipeline's guess.
  replicas: 1,
  label: serviceName,
});

const dependencyNode = (idFactory: () => string, dependency: InferredDependency): NodeInstance => ({
  id: idFactory(),
  component: dependency.componentId,
  replicas: 1,
  label: dependency.targetName ?? dependency.system,
});

/** `InferredEdge`/`DependencyEdge` share the same `{from, to, fanout}` shape
 *  by construction — this just resolves each side's node id and drops the
 *  edge if either end never got a node (invariant 6 needs two real ones). */
const resolvedEdge = (
  idFactory: () => string,
  now: () => string,
  nodeIdByName: ReadonlyMap<string, string>,
  inferred: InferredEdge | DependencyEdge,
): Edge[] => {
  const fromNodeId = nodeIdByName.get(inferred.from);
  const toNodeId = nodeIdByName.get(inferred.to);
  if (!fromNodeId || !toNodeId) return [];

  return [measuredEdge(idFactory, now, fromNodeId, toNodeId, inferred.fanout)];
};

export function createOtelImportedDesign(
  idFactory: () => string,
  now: () => string,
  traceJsonText: string,
): OtelImportedDesign {
  const spans = parseTraces(traceJsonText);
  const serviceNames = [...new Set(spans.map((span) => span.serviceName))];

  const nodeIdByName = new Map<string, string>();
  const nodes: NodeInstance[] = serviceNames.map((serviceName) => {
    const node = serviceNode(idFactory, serviceName);
    nodeIdByName.set(serviceName, node.id);
    return node;
  });

  const { dependencies, edges: dependencyEdges, skipped } = inferDependencies(spans);
  dependencies.forEach((dependency) => {
    const node = dependencyNode(idFactory, dependency);
    nodeIdByName.set(dependency.key, node.id);
    nodes.push(node);
  });

  const serviceEdges = inferEdges(spans);
  const edges: Edge[] = [
    ...serviceEdges.flatMap((inferred) => resolvedEdge(idFactory, now, nodeIdByName, inferred)),
    ...dependencyEdges.flatMap((inferred) => resolvedEdge(idFactory, now, nodeIdByName, inferred)),
  ];

  const clientNodeId = idFactory();
  const entryService = entryServiceFor(spans);
  const entryNodeId = entryService ? nodeIdByName.get(entryService) : undefined;
  const entryEdges: Edge[] = entryNodeId
    ? [passThroughEdge(idFactory, clientNodeId, entryNodeId)]
    : [];

  const design: Design = {
    schema: "sdc/design@1",
    id: idFactory(),
    title: "Imported from a trace export",
    nodes: [{ id: clientNodeId, component: CLIENT_COMPONENT_ID, replicas: 1 }, ...nodes],
    edges: [...edges, ...entryEdges],
  };

  // Each entry is the bare system value (`"some-future-database"`), not
  // `"db.system: some-future-database"` — `dependencyMappingFor` doesn't say
  // which attribute matched, so there's no key to prefix it with.
  return { design, skipped };
}
