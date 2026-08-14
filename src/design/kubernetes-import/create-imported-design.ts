import { componentIdFor } from "./component-mapping";
import { inferEdges, workloadsForService } from "./edges";
import { isK8sWorkload, parseManifests } from "./manifest";

import type { InferredWorkloadEdge } from "./edges";
import type { K8sIngressResource, K8sResource, K8sWorkloadResource } from "./manifest";
import type { Design, Edge, NodeInstance } from "@/design/design";

/**
 * A `Design` built from a Kubernetes manifest set — pure, client-safe, no
 * store, no auth, the shape `new-design.ts`'s seeds already have.
 *
 * `now` is a parameter for the reason `idFactory` is: invariant 1's
 * no-ambient-state discipline reaches anything meant to be deterministic given
 * its inputs, and `Provenance.createdAt` is the only other clock here.
 */
export interface ImportedDesign {
  design: Design;
  /**
   * Every workload recognised but not mappable onto a registry component, as
   * Kubernetes' own `"kind/name"`. Not a failure: invariant 6 requires the
   * design that DOES get built to run, not that nothing was left out.
   */
  skipped: string[];
}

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

export function createImportedDesign(
  idFactory: () => string,
  now: () => string,
  manifestText: string,
): ImportedDesign {
  const resources = parseManifests(manifestText);
  const workloads = resources.filter(isK8sWorkload);

  const nodeIdByWorkload = new Map<K8sWorkloadResource, string>();
  const skipped: string[] = [];
  const nodes: NodeInstance[] = [];

  workloads.forEach((workload) => {
    const componentId = componentIdFor(workload);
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
      provenance: { replicas: { source: "derived", createdAt: now() } },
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

  const design: Design = {
    schema: "sdc/design@1",
    id: idFactory(),
    title: "Imported design",
    nodes: [{ id: clientNodeId, component: CLIENT_COMPONENT_ID, replicas: 1 }, ...nodes],
    edges: [...workloadEdges, ...entryEdges],
  };

  return { design, skipped };
}
