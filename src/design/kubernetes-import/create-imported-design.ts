import { componentIdFor } from "./component-mapping";
import { inferEdges, workloadsForService } from "./edges";
import { isK8sWorkload, parseManifests } from "./manifest";

import type { InferredEdge } from "./edges";
import type { K8sIngressResource, K8sResource, K8sWorkloadResource } from "./manifest";
import type { Design, Edge, NodeInstance } from "@/design/design";

/**
 * A `Design` built from a Kubernetes manifest set, the same
 * `(idFactory, source) => result` shape `createSeedDesign` and
 * `createScenarioSeedDesign` already have (`new-design.ts`) — pure,
 * client-safe, no store, no auth.
 *
 * `now` is a parameter for the same reason `idFactory` is: invariant 1's
 * no-ambient-state discipline extends past `solve()` to anything meant to be
 * deterministic given its inputs, and a `Provenance.createdAt` timestamp is the one
 * other piece of ambient state this pipeline needs. A fixed clock makes the
 * whole function trivially testable the same way a fixed id sequence already
 * does.
 *
 * Deliberately returns `{ design, skipped }` rather than a `Design` alone —
 * the caller (Step 4's entry point) still owns pairing the result with
 * `createDefaultWorkload`, the same call every other entry point already
 * makes, and still owns deciding what to do with `skipped`.
 */
export interface ImportedDesign {
  design: Design;
  /**
   * Every `Deployment`/`StatefulSet` this importer recognized but could not
   * map onto a registry component, as `"kind/name"` — Kubernetes' own
   * addressing shape. Not a failure: invariant 6 only requires the design
   * that DOES get built to run, not that nothing was left out of it.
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
 * Which workloads external traffic reaches first — what the synthesized
 * client node connects to.
 *
 * An `Ingress` naming a Service is the stronger signal and wins whenever one
 * exists: it states outright that traffic enters here, where the fallback
 * only infers it by absence. Without an `Ingress` at all — the common case
 * for a manifest set that omits routing, or keeps it managed separately — a
 * workload nothing else in this set calls is the honest fallback: something
 * outside this upload must be what reaches it.
 */
const entryPointWorkloads = (
  resources: readonly K8sResource[],
  edges: readonly InferredEdge[],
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
    // Either endpoint may have been skipped above — an edge cannot name a
    // node that was never created (invariant 6).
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
