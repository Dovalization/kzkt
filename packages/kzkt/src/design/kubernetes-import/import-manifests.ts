import { workloadComponent } from "./component-mapping";
import { inferEdges, workloadsForService } from "./edges";
import { isK8sWorkload, parseManifests } from "./manifest";

import type { WorkloadComponent } from "./component-mapping";
import type { InferredWorkloadEdge } from "./edges";
import type { K8sIngressResource, K8sResource, K8sWorkloadResource } from "./manifest";
import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { ImportResult } from "kzkt/design/import-result";
import type { Provenance } from "kzkt/primitives";

const CLIENT_COMPONENT_ID = "traffic.client";
const PASS_THROUGH_FANOUT = { bySegment: { default: 1 } };
const ASSUMED = { source: "assumed" } as const;

/** A reference with its direction and its mode decided, and a mark on each part that is a guess. */
interface DirectedEdge extends InferredWorkloadEdge {
  mode: Edge["mode"];
  provenance?: Provenance;
}

const isIngress = (resource: K8sResource): resource is K8sIngressResource =>
  resource.kind === "Ingress";

const ingressBackendServiceNames = (resources: readonly K8sResource[]): string[] =>
  resources
    .filter(isIngress)
    .flatMap((ingress) => ingress.spec.rules ?? [])
    .flatMap((rule) => rule.http?.paths ?? [])
    .flatMap((path) => (path.backend?.service ? [path.backend.service.name] : []));

/**
 * Which workloads external traffic reaches first. An `Ingress` naming a Service
 * states it outright and wins whenever one exists; without one — a manifest set
 * that omits routing, or keeps it managed elsewhere — a workload nothing else
 * calls is the honest fallback.
 */
const entryPointWorkloads = (
  resources: readonly K8sResource[],
  edges: readonly InferredWorkloadEdge[],
): K8sWorkloadResource[] => {
  const viaIngress = workloadsBehindIngress(resources);
  if (viaIngress.length > 0) return viaIngress;

  const hasIncomingEdge = new Set(edges.map((edge) => edge.to));
  return resources.filter(isK8sWorkload).filter((workload) => !hasIncomingEdge.has(workload));
};

const workloadsBehindIngress = (resources: readonly K8sResource[]): K8sWorkloadResource[] => [
  ...new Set(
    ingressBackendServiceNames(resources).flatMap((name) => workloadsForService(name, resources)),
  ),
];

/**
 * The direction and the mode of each reference.
 *
 * A manifest gives a workload the address of a broker, and not the direction of
 * the messages. A workload that something calls does work on request, so it
 * publishes. A workload that nothing calls has no other source of work, so it
 * consumes. Both ends get a mark, because the user can know better.
 *
 * A call between two services is synchronous as a guess: a manifest states no
 * mode. A call to a store is synchronous with no mark, because a store answers.
 * Phase 57, decisions 12 and 13.
 */
const directedEdges = (
  references: readonly InferredWorkloadEdge[],
  roleByWorkload: ReadonlyMap<K8sWorkloadResource, WorkloadComponent["role"]>,
  calledFromOutside: ReadonlySet<K8sWorkloadResource>,
): DirectedEdge[] => {
  const hasCaller = (workload: K8sWorkloadResource): boolean =>
    calledFromOutside.has(workload) || references.some((reference) => reference.to === workload);

  return references.map(({ from, to }): DirectedEdge => {
    const fromRole = roleByWorkload.get(from);
    const toRole = roleByWorkload.get(to);

    if (toRole === "broker" && fromRole !== "broker") {
      const ends = hasCaller(from) ? { from, to } : { from: to, to: from };
      return { ...ends, mode: "async", provenance: { from: ASSUMED, to: ASSUMED } };
    }
    if (fromRole === "broker") return { from, to, mode: "async" };
    if (fromRole === "service" && toRole === "service") {
      return { from, to, mode: "sync", provenance: { mode: ASSUMED } };
    }
    return { from, to, mode: "sync" };
  });
};

const passThroughEdge = (idFactory: () => string, fromNodeId: string, toNodeId: string): Edge => ({
  id: idFactory(),
  from: { node: fromNodeId },
  to: { node: toNodeId },
  mode: "sync",
  fanout: PASS_THROUGH_FANOUT,
});

/**
 * A `Design` built from a Kubernetes manifest set — pure, client-safe, no
 * store, no auth, the shape `new-design.ts`'s seeds already have.
 *
 * `idFactory` is a parameter for invariant 1's reason: no-ambient-state reaches
 * anything meant to be deterministic given its inputs. It is now the ONLY such
 * parameter — `Provenance.createdAt` was the other clock here and is gone, so
 * the same manifests twice produce the same design rather than two that differ
 * by a timestamp nothing reads.
 *
 * `skipped` names every workload recognised but not mappable onto a registry
 * component, as Kubernetes' own `"kind/name"`. Not a failure: invariant 6 asks
 * that the design which DOES get built runs, not that nothing was left out.
 */
export function importManifests(idFactory: () => string, manifestText: string): ImportResult {
  const resources = parseManifests(manifestText);
  const workloads = resources.filter(isK8sWorkload);

  const nodeIdByWorkload = new Map<K8sWorkloadResource, string>();
  const roleByWorkload = new Map<K8sWorkloadResource, WorkloadComponent["role"]>();
  const skipped: string[] = [];
  const nodes: NodeInstance[] = [];

  workloads.forEach((workload) => {
    const component = workloadComponent(workload);
    if (!component) {
      skipped.push(`${workload.kind}/${workload.metadata.name}`);
      return;
    }

    const nodeId = idFactory();
    nodeIdByWorkload.set(workload, nodeId);
    roleByWorkload.set(workload, component.role);
    nodes.push({
      id: nodeId,
      component: component.componentId,
      // Kubernetes' own default when a Deployment/StatefulSet omits it.
      replicas: workload.spec.replicas ?? 1,
      label: workload.metadata.name,
      provenance: {
        // The default of a Deployment is a guess. A component that an image names is not.
        ...(component.role === "service" ? { component: ASSUMED } : {}),
        replicas: { source: "derived" },
      },
    });
  });

  const inferredEdges = directedEdges(
    inferEdges(resources),
    roleByWorkload,
    new Set(workloadsBehindIngress(resources)),
  );
  const workloadEdges: Edge[] = inferredEdges.flatMap((inferred) => {
    const fromNodeId = nodeIdByWorkload.get(inferred.from);
    const toNodeId = nodeIdByWorkload.get(inferred.to);
    // Either endpoint may have been skipped above, and an edge cannot name a
    // node that was never created.
    if (!fromNodeId || !toNodeId) return [];

    return [
      {
        ...passThroughEdge(idFactory, fromNodeId, toNodeId),
        mode: inferred.mode,
        ...(inferred.provenance ? { provenance: inferred.provenance } : {}),
      },
    ];
  });

  const clientNodeId = idFactory();
  const entryEdges: Edge[] = entryPointWorkloads(resources, inferredEdges).flatMap((workload) => {
    const targetNodeId = nodeIdByWorkload.get(workload);
    return targetNodeId ? [passThroughEdge(idFactory, clientNodeId, targetNodeId)] : [];
  });

  const placed: Design = {
    schema: "sdc/design@1",
    title: "Imported design",
    nodes: [{ id: clientNodeId, component: CLIENT_COMPONENT_ID, replicas: 1 }, ...nodes],
    edges: [...workloadEdges, ...entryEdges],
  };

  // No `layout`, deliberately. A position is a fact about a BOARD — how big a
  // card is, what its name and marks add to it — and none of that is knowable
  // here. `/import` lays the design out on arrival, which is the only place it
  // is ever opened. scope-layered-layout
  const design: Design = placed;

  // A manifest states desired state, never observed behaviour: there is no
  // duration anywhere in a Deployment. Empty rather than optional, so a reader
  // handles one shape for both importers.
  return { design, skipped, observed: [] };
}
