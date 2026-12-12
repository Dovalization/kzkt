import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { DEFAULT_SERVICE_COMPONENT_ID } from "./component-mapping";
import { inferDependencies } from "./dependencies";
import { findEntryServiceName, inferEdges } from "./edges";
import { toTraceFigure } from "./figure";
import { getMeasuredRate, getObservedFigures } from "./observed";
import {
  buildMeasuredServiceTimes,
  buildSkippedUntimedSpans,
  MIN_TAIL_REQUEST_COUNT,
} from "./timing";
import { readTraces } from "./trace";

import type { DependencyEdge, InferredDependency } from "./dependencies";
import type { InferredServiceEdge } from "./edges";
import type { Design, Edge, NodeInstance, ObservedFigures } from "kzkt/design/design";
import type { ImportResult, NodeServiceTimeComparison, Skipped } from "kzkt/design/import-result";
import type { Provenance } from "kzkt/primitives";
import type { ComponentDefinition } from "kzkt/registry/component";

const CLIENT_COMPONENT_ID = "client";

/** Why something is not on the board. One sentence for one cause, because the preview groups by it. */
const NOT_PLACED = {
  unknownSystem: "The import does not know this system. Add these by hand.",
  unnamedResource: "These have no service name, so the import has no node for them.",
} as const;

const buildSkippedSpans = (unnamedSpanCount: number): Skipped[] =>
  unnamedSpanCount === 0
    ? []
    : [
        {
          label: `${String(unnamedSpanCount)} ${unnamedSpanCount === 1 ? "span" : "spans"}`,
          reason: NOT_PLACED.unnamedResource,
        },
      ];

const PASS_THROUGH_FANOUT = 1;
const ASSUMED = { source: "assumed" } as const;

const buildPassThroughEdge = (
  idFactory: () => string,
  fromNodeId: string,
  toNodeId: string,
): Edge => ({
  id: idFactory(),
  from: { nodeId: fromNodeId },
  to: { nodeId: toNodeId },
  mode: "sync",
  fanout: PASS_THROUGH_FANOUT,
});

/** Sparse: a node with no observed figure has no `observed` key. */
const withObserved = (node: NodeInstance, observed: ObservedFigures | undefined): NodeInstance =>
  observed === undefined || Object.keys(observed).length === 0 ? node : { ...node, observed };

const buildServiceNode = (idFactory: () => string, serviceName: string): NodeInstance => ({
  id: idFactory(),
  componentId: DEFAULT_SERVICE_COMPONENT_ID,
  // No signal in a trace says how many replicas serve a request, where
  // Kubernetes' `spec.replicas` was a stated fact.
  replicas: 1,
  label: serviceName,
});

const buildDependencyNode = (
  idFactory: () => string,
  dependency: InferredDependency,
): NodeInstance => ({
  id: idFactory(),
  componentId: dependency.componentId,
  replicas: 1,
  label: dependency.targetName ?? dependency.system,
});

/**
 * Drops the edge if either end never got a node — invariant 6 needs two real
 * ones. A fanout that the spans gave is `measured`. A delivery from a broker
 * has none, and passes each message through.
 */
const buildResolvedEdges = (
  idFactory: () => string,
  nodeIdByName: ReadonlyMap<string, string>,
  inferred: InferredServiceEdge | DependencyEdge,
): Edge[] => {
  const fromNodeId = nodeIdByName.get(inferred.from);
  const toNodeId = nodeIdByName.get(inferred.to);
  if (!fromNodeId || !toNodeId) return [];

  const isDirectionAssumed = "isDirectionAssumed" in inferred;
  const provenance: Provenance = {
    ...(isDirectionAssumed ? { from: ASSUMED, to: ASSUMED } : {}),
    ...(inferred.fanout === undefined ? {} : { fanout: { source: "measured" } }),
  };

  return [
    {
      id: idFactory(),
      from: { nodeId: fromNodeId },
      to: { nodeId: toNodeId },
      mode: inferred.mode,
      fanout: inferred.fanout === undefined ? PASS_THROUGH_FANOUT : toTraceFigure(inferred.fanout),
      ...(Object.keys(provenance).length > 0 ? { provenance } : {}),
    },
  ];
};

/**
 * A `Design` built from an OTLP trace export — the same
 * `(idFactory, source) => ImportResult` shape `importManifests` has: pure,
 * client-safe, no store, no auth.
 *
 * `skipped` names every unrecognised `db.system`/`messaging.system` value the
 * batch carried, as the bare value (`"some-future-database"`) rather than the
 * `kind/name` the Kubernetes importer reports: a span has no such identity,
 * and `getDependencyMapping` does not say which attribute matched. It also counts
 * the spans of a resource with no `service.name`.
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
  const { spans, unnamedSpanCount } = readTraces(traceJsonText);
  const serviceNames = [...new Set(spans.map((span) => span.serviceName))];

  const figuresByName = getObservedFigures(spans);

  const nodeIdByName = new Map<string, string>();
  const nodes: NodeInstance[] = serviceNames.map((serviceName) => {
    const node = withObserved(
      buildServiceNode(idFactory, serviceName),
      figuresByName.get(serviceName),
    );
    nodeIdByName.set(serviceName, node.id);
    return node;
  });

  const { dependencies, edges: dependencyEdges, skipped } = inferDependencies(spans);
  dependencies.forEach((dependency) => {
    const node = withObserved(
      buildDependencyNode(idFactory, dependency),
      figuresByName.get(dependency.key),
    );
    nodeIdByName.set(dependency.key, node.id);
    nodes.push(node);
  });

  const serviceEdges = inferEdges(spans);
  const edges: Edge[] = [
    ...serviceEdges.flatMap((inferred) => buildResolvedEdges(idFactory, nodeIdByName, inferred)),
    ...dependencyEdges.flatMap((inferred) => buildResolvedEdges(idFactory, nodeIdByName, inferred)),
  ];

  const clientNodeId = idFactory();
  const entryService = findEntryServiceName(spans);
  const entryNodeId = entryService ? nodeIdByName.get(entryService) : undefined;
  const entryEdges: Edge[] = entryNodeId
    ? [buildPassThroughEdge(idFactory, clientNodeId, entryNodeId)]
    : [];

  const placed: Design = {
    title: "Imported from a trace export",
    nodes: [{ id: clientNodeId, componentId: CLIENT_COMPONENT_ID, replicas: 1 }, ...nodes],
    edges: [...edges, ...entryEdges],
  };

  // No `layout`, deliberately — see `kubernetes-import/import-manifests.ts`.
  const design: Design = placed;
  const serviceTimes = buildServiceTimeComparisons(spans, design, components);
  const rate = getMeasuredRate(spans);

  return {
    design: withMeasuredServiceTimes(design, serviceTimes),
    // The rate that the spans show, and not the default of 2,000 rps (A59).
    ...(rate === undefined
      ? {}
      : {
          workload: {
            ...buildDefaultWorkload(clientNodeId),
            rps: rate.rps,
            provenance: { rps: { source: "measured" as const } },
          },
          measuredRate: {
            rps: rate.rps,
            requestCount: rate.requestCount,
            windowMs: rate.windowMs,
            entryLabel: rate.entryService,
          },
        }),
    skipped: [
      ...skipped.map((system) => ({ label: system, reason: NOT_PLACED.unknownSystem })),
      ...buildSkippedSpans(unnamedSpanCount),
    ],
    serviceTimes,
    // A store or a broker has no spans of its own, so only a service is here.
    untimed: buildSkippedUntimedSpans(spans),
  };
}

/**
 * The measured pair written onto the nodes it was measured from.
 *
 * **This is the condition the whole sizing claim is conditional on.** `ROADMAP.md`:
 * "supply measured figures and the same arithmetic sizes" — and an import is
 * precisely somebody supplying them, from spans their own system emitted. Until
 * the pair was settable the importer read both quantiles out of the export and
 * then threw the tail away, because `serviceTimeMs` took one number and the
 * registry's ratio invented the other.
 *
 * Sparse, per invariant 3: a quantile that measured zero is not written, since
 * zero here means the spans carried no usable time rather than that the work
 * was free. The two halves are written independently for the same reason — a
 * service with a real tail and a sub-millisecond median states the tail alone,
 * and keeps the registry's median rather than claiming to be instantaneous.
 *
 * `provenance` says which figures these are, which is what makes the claim
 * per-figure rather than a mode: a design where the store was measured and the
 * app server was guessed can size the store and say so. The field has been in
 * the schema since `@1` and written by both importers; this is the first thing
 * that writes it beside a number a user would act on.
 */
const withMeasuredServiceTimes = (
  design: Design,
  serviceTimes: readonly NodeServiceTimeComparison[],
): Design => {
  const measuredByNodeId = new Map(serviceTimes.map((timing) => [timing.nodeId, timing]));
  if (measuredByNodeId.size === 0) return design;

  return {
    ...design,
    nodes: design.nodes.map((node) => {
      const timing = measuredByNodeId.get(node.id);
      if (!timing) return node;

      const stated: Record<string, number> = {
        ...(timing.measured.serviceTimeP50Ms > 0
          ? { serviceTimeP50Ms: timing.measured.serviceTimeP50Ms }
          : {}),
        ...(timing.measured.serviceTimeP99Ms > 0 && timing.requestCount >= MIN_TAIL_REQUEST_COUNT
          ? { serviceTimeP99Ms: timing.measured.serviceTimeP99Ms }
          : {}),
      };
      const keys = Object.keys(stated);
      if (keys.length === 0) return node;

      return {
        ...node,
        params: { ...node.params, ...stated },
        provenance: {
          ...node.provenance,
          ...Object.fromEntries(keys.map((key) => [key, { source: "measured" as const }])),
        },
      };
    }),
  };
};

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
const buildServiceTimeComparisons = (
  spans: readonly Parameters<typeof buildMeasuredServiceTimes>[0][number][],
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition> | undefined,
): NodeServiceTimeComparison[] => {
  if (!components) return [];

  const nodeByLabel = new Map(design.nodes.map((node) => [node.label ?? node.id, node]));

  return buildMeasuredServiceTimes(spans).flatMap((measured) => {
    const node = nodeByLabel.get(measured.serviceName);
    const assumed = node && components.get(node.componentId)?.baseline.serviceTimeMs;
    if (!node || !assumed) return [];

    return [
      {
        nodeId: node.id,
        label: measured.serviceName,
        requestCount: measured.requestCount,
        measured: {
          serviceTimeP50Ms: measured.serviceTimeP50Ms,
          serviceTimeP99Ms: measured.serviceTimeP99Ms,
        },
        assumed: { serviceTimeP50Ms: assumed.p50, serviceTimeP99Ms: assumed.p99 },
        p99Operation: measured.p99Operation,
      },
    ];
  });
};
