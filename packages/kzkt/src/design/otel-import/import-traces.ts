import { layeredLayout } from "../auto-layout";
import { DEFAULT_SERVICE_COMPONENT_ID } from "./component-mapping";
import { inferDependencies } from "./dependencies";
import { entryServiceName, inferEdges } from "./edges";
import { observedServiceTimes } from "./timing";
import { parseTraces } from "./trace";

import type { DependencyEdge, InferredDependency } from "./dependencies";
import type { InferredServiceEdge } from "./edges";
import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { ImportResult, ObservedNodeTiming } from "kzkt/design/import-result";
import type { ComponentDefinition } from "kzkt/registry/component";

const CLIENT_COMPONENT_ID = "traffic.client";
const PASS_THROUGH_FANOUT = { bySegment: { default: 1 } };

const measuredEdge = (
  idFactory: () => string,
  fromNodeId: string,
  toNodeId: string,
  fanout: number,
): Edge => ({
  id: idFactory(),
  from: { node: fromNodeId },
  to: { node: toNodeId },
  mode: "sync",
  fanout: { bySegment: { default: fanout } },
  // The schema's only `measured` provenance: every other imported field,
  // Kubernetes' replica counts included, is `derived`.
  provenance: { fanout: { source: "measured" } },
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
  // No signal in a trace says how many replicas serve a request, where
  // Kubernetes' `spec.replicas` was a stated fact.
  replicas: 1,
  label: serviceName,
});

const dependencyNode = (idFactory: () => string, dependency: InferredDependency): NodeInstance => ({
  id: idFactory(),
  component: dependency.componentId,
  replicas: 1,
  label: dependency.targetName ?? dependency.system,
});

/** Drops the edge if either end never got a node — invariant 6 needs two real
 *  ones. `InferredServiceEdge` and `DependencyEdge` share a shape by construction. */
const resolvedEdge = (
  idFactory: () => string,
  nodeIdByName: ReadonlyMap<string, string>,
  inferred: InferredServiceEdge | DependencyEdge,
): Edge[] => {
  const fromNodeId = nodeIdByName.get(inferred.from);
  const toNodeId = nodeIdByName.get(inferred.to);
  if (!fromNodeId || !toNodeId) return [];

  return [measuredEdge(idFactory, fromNodeId, toNodeId, inferred.fanout)];
};

/**
 * A `Design` built from an OTLP trace export — the same
 * `(idFactory, source) => ImportResult` shape `importManifests` has: pure,
 * client-safe, no store, no auth.
 *
 * `skipped` names every unrecognised `db.system`/`messaging.system` value the
 * batch carried, as the bare value (`"some-future-database"`) rather than the
 * `kind/name` the Kubernetes importer reports: a span has no such identity,
 * and `dependencyMapping` does not say which attribute matched.
 */
export function importTraces(
  idFactory: () => string,
  traceJsonText: string,
  /**
   * Optional, and the option is the point: the topology half of this import
   * needs no registry, and only the measured-against-assumed comparison does.
   * A caller with no components in hand still gets a design.
   */
  components?: ReadonlyMap<string, ComponentDefinition>,
): ImportResult {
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
    ...serviceEdges.flatMap((inferred) => resolvedEdge(idFactory, nodeIdByName, inferred)),
    ...dependencyEdges.flatMap((inferred) => resolvedEdge(idFactory, nodeIdByName, inferred)),
  ];

  const clientNodeId = idFactory();
  const entryService = entryServiceName(spans);
  const entryNodeId = entryService ? nodeIdByName.get(entryService) : undefined;
  const entryEdges: Edge[] = entryNodeId
    ? [passThroughEdge(idFactory, clientNodeId, entryNodeId)]
    : [];

  const placed: Design = {
    schema: "sdc/design@1",
    title: "Imported from a trace export",
    nodes: [{ id: clientNodeId, component: CLIENT_COMPONENT_ID, replicas: 1 }, ...nodes],
    edges: [...edges, ...entryEdges],
  };

  // Laid out from the topology the trace just described. Without this every
  // imported design falls to `board/layout.ts`'s one-row safety net, which is
  // unreadable past about six services.
  const design: Design = { ...placed, layout: layeredLayout(placed) };

  return { design, skipped, observed: observedTimings(spans, design, components) };
}

/**
 * The measured pair beside the assumed one, for every service the export timed.
 *
 * Needs the registry, which is why it is here and not in `timing.ts`: the
 * assumed half is a `ComponentDefinition`'s own `serviceTimeMs`, and
 * `timing.ts` reads spans and nothing else. Components arrive as an argument
 * exactly as they do to `solve()` — the engine never loads a registry.
 *
 * A service the trace timed but the design did not place, or one whose
 * component states no service time, contributes nothing: there is no
 * comparison to draw, and a row showing a measurement against a blank is a row
 * that reads as a defect in the measurement.
 */
const observedTimings = (
  spans: readonly Parameters<typeof observedServiceTimes>[0][number][],
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition> | undefined,
): ObservedNodeTiming[] => {
  if (!components) return [];

  const nodeByLabel = new Map(design.nodes.map((node) => [node.label ?? node.id, node]));

  return observedServiceTimes(spans).flatMap((observed) => {
    const node = nodeByLabel.get(observed.serviceName);
    const assumed = node && components.get(node.component)?.capacity.serviceTimeMs;
    if (!node || !assumed) return [];

    return [
      {
        nodeId: node.id,
        label: observed.serviceName,
        samples: observed.samples,
        measured: { p50Ms: observed.p50Ms, p99Ms: observed.p99Ms },
        assumed: { p50Ms: assumed.p50, p99Ms: assumed.p99 },
      },
    ];
  });
};
