import { workloadComponentId } from "./component-mapping";
import { inferEdges, workloadsForService } from "./edges";
import { isK8sWorkload, parseManifests } from "./manifest";

import type { InferredWorkloadEdge } from "./edges";
import type { K8sIngressResource, K8sResource, K8sWorkloadResource } from "./manifest";
import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { ImportResult } from "kzkt/design/import-result";

const CLIENT_COMPONENT_ID = "traffic.client";
const PASS_THROUGH_FANOUT = { bySegment: { default: 1 } };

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
  const viaIngress = [
    ...new Set(
      ingressBackendServiceNames(resources).flatMap((name) => workloadsForService(name, resources)),
    ),
  ];
  if (viaIngress.length > 0) return viaIngress;

  const hasIncomingEdge = new Set(edges.map((edge) => edge.to));
  return resources.filter(isK8sWorkload).filter((workload) => !hasIncomingEdge.has(workload));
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
  const skipped: string[] = [];
  const nodes: NodeInstance[] = [];

  workloads.forEach((workload) => {
    const componentId = workloadComponentId(workload);
    if (!componentId) {
      skipped.push(`${workload.kind}/${workload.metadata.name}`);
      return;
    }

    const nodeId = idFactory();
    nodeIdByWorkload.set(workload, nodeId);
    nodes.push({
      id: nodeId,
      component: componentId,
      // Kubernetes' own default when a Deployment/StatefulSet omits it.
      replicas: workload.spec.replicas ?? 1,
      label: workload.metadata.name,
      provenance: { replicas: { source: "derived" } },
    });
  });

  const inferredEdges = inferEdges(resources);
  const workloadEdges: Edge[] = inferredEdges.flatMap((inferred) => {
    const fromNodeId = nodeIdByWorkload.get(inferred.from);
    const toNodeId = nodeIdByWorkload.get(inferred.to);
    // Either endpoint may have been skipped above, and an edge cannot name a
    // node that was never created.
    if (!fromNodeId || !toNodeId) return [];

    return [passThroughEdge(idFactory, fromNodeId, toNodeId)];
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
  // is ever opened. `docs/scoping/scope-layered-layout.md`
  const design: Design = placed;

  // A manifest states desired state, never observed behaviour: there is no
  // duration anywhere in a Deployment. Empty rather than optional, so a reader
  // handles one shape for both importers.
  return { design, skipped, observed: [] };
}
