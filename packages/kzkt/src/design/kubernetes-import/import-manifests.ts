import { findHighestHoldingRps } from "kzkt/simulation/traffic-sweep";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { findWorkloadComponent } from "./component-mapping";
import { findWorkloadsFor, inferEdges } from "./edges";
import { isK8sWorkload, readManifests } from "./manifest";

import type { WorkloadComponent } from "./component-mapping";
import type { InferredWorkloadEdge } from "./edges";
import type {
  K8sIngressResource,
  K8sResource,
  K8sServiceResource,
  K8sWorkloadResource,
  UnreadObject,
} from "./manifest";
import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { ImportResult, Skipped } from "kzkt/design/import-result";
import type { Provenance } from "kzkt/primitives";
import type { ComponentDefinition } from "kzkt/registry/component";

const CLIENT_COMPONENT_ID = "client";
const INGRESS_COMPONENT_ID = "load-balancer";
const PASS_THROUGH_FANOUT = 1;
const ASSUMED = { source: "assumed" } as const;

/** Why an object is not on the board. One sentence for one cause, because the preview groups by it. */
const NOT_PLACED = {
  unreadKind: "Only Deployments, StatefulSets, Services and Ingresses are imported.",
  daemonSet: "A DaemonSet runs on each node of the cluster. The import does not place it.",
  absentFields: "These do not have the fields that the import reads.",
  unknownImage: "No component matches the image. Add these by hand.",
  ingressWithoutWorkload: "These send requests to no workload that is on the board.",
} as const;

const buildSkippedUnread = ({ kind, name, isOfReadKind }: UnreadObject): Skipped => {
  const reason = isOfReadKind
    ? NOT_PLACED.absentFields
    : kind === "DaemonSet"
      ? NOT_PLACED.daemonSet
      : NOT_PLACED.unreadKind;

  return { label: name === "" ? kind : `${kind}/${name}`, reason };
};

/** A reference with its direction and its mode decided, and a mark on each part that is a guess. */
interface DirectedEdge extends InferredWorkloadEdge {
  mode: Edge["mode"];
  provenance?: Provenance;
}

const isIngress = (resource: K8sResource): resource is K8sIngressResource =>
  resource.kind === "Ingress";

/**
 * The Services that an Ingress sends requests to. Its default backend counts only where no rule
 * names one: beside rules it takes the requests that match none of them, and often only says so.
 */
const listBackendServiceNames = ({ spec }: K8sIngressResource): string[] => {
  const byRule = (spec.rules ?? [])
    .flatMap((rule) => rule.http?.paths ?? [])
    .flatMap(({ backend }) => (backend?.service ? [backend.service.name] : []));
  if (byRule.length > 0) return byRule;

  return spec.defaultBackend?.service ? [spec.defaultBackend.service.name] : [];
};

const isExposedService = (resource: K8sResource): resource is K8sServiceResource =>
  resource.kind === "Service" &&
  (resource.spec.type === "LoadBalancer" || resource.spec.type === "NodePort");

/**
 * The workloads that the manifests expose to traffic from outside the cluster.
 * An `Ingress` that names a Service states it. With no Ingress, a Service of
 * type `LoadBalancer` or `NodePort` states it.
 */
const findExposedWorkloads = (resources: readonly K8sResource[]): K8sWorkloadResource[] => {
  const viaIngress = resources
    .filter(isIngress)
    .flatMap(listBackendServiceNames)
    .flatMap((name) => findWorkloadsFor(name, resources));
  if (viaIngress.length > 0) return [...new Set(viaIngress)];

  return [
    ...new Set(
      resources
        .filter(isExposedService)
        .flatMap((service) => findWorkloadsFor(service.metadata.name, resources)),
    ),
  ];
};

/** An Ingress, with the workloads on the board that it sends requests to. */
interface IngressRoute {
  name: string;
  workloads: K8sWorkloadResource[];
}

const findIngressRoutes = (
  resources: readonly K8sResource[],
  placed: ReadonlyMap<K8sWorkloadResource, string>,
): IngressRoute[] =>
  resources.filter(isIngress).map((ingress) => ({
    name: ingress.metadata.name,
    workloads: [
      ...new Set(
        listBackendServiceNames(ingress)
          .flatMap((name) => findWorkloadsFor(name, resources))
          .filter((workload) => placed.has(workload)),
      ),
    ],
  }));

const collectReachableWorkloads = (
  frontier: readonly K8sWorkloadResource[],
  reached: ReadonlySet<K8sWorkloadResource>,
  edges: readonly InferredWorkloadEdge[],
): ReadonlySet<K8sWorkloadResource> => {
  const next = [
    ...new Set(
      edges
        .filter((edge) => frontier.includes(edge.from) && !reached.has(edge.to))
        .map((edge) => edge.to),
    ),
  ];

  return next.length === 0
    ? reached
    : collectReachableWorkloads(next, new Set([...reached, ...next]), edges);
};

/** How many workloads the calls and the messages of a workload reach. */
const countReachable = (
  start: K8sWorkloadResource,
  edges: readonly InferredWorkloadEdge[],
): number => collectReachableWorkloads([start], new Set([start]), edges).size - 1;

interface FrontDoor {
  workloads: K8sWorkloadResource[];
  isAssumed: boolean;
}

/**
 * Where the client enters, and whether that is a guess.
 */
const findFrontDoor = (
  resources: readonly K8sResource[],
  edges: readonly InferredWorkloadEdge[],
  placed: readonly K8sWorkloadResource[],
): FrontDoor => {
  const stated = findExposedWorkloads(resources).filter((workload) => placed.includes(workload));
  if (stated.length > 0) return { workloads: stated, isAssumed: false };

  const hasCaller = new Set(edges.map((edge) => edge.to));
  const withoutCaller = placed.filter((workload) => !hasCaller.has(workload));
  const candidates = withoutCaller.length > 0 ? withoutCaller : placed;

  const widest = candidates.reduce<K8sWorkloadResource | undefined>(
    (best, candidate) =>
      best === undefined || countReachable(candidate, edges) > countReachable(best, edges)
        ? candidate
        : best,
    undefined,
  );

  return { workloads: widest ? [widest] : [], isAssumed: true };
};

/**
 * The direction and the mode of each reference.
 */
const buildDirectedEdges = (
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

/**
 * Equal shares for the edges of one node, because a manifest states none. Without a share each edge
 * takes every request.
 */
const splitEvenly = (edges: Edge[]): Edge[] =>
  edges.length < 2
    ? edges
    : edges.map((edge) => ({
        ...edge,
        trafficShare: 1 / edges.length,
        provenance: { ...edge.provenance, trafficShare: ASSUMED },
      }));

/**
 * A load balancer for each Ingress, between the client and its workloads. It has no settings, so
 * its figures are the defaults of the component.
 */
const buildIngressNodes = (
  idFactory: () => string,
  clientNodeId: string,
  routes: readonly IngressRoute[],
  nodeIdByWorkload: ReadonlyMap<K8sWorkloadResource, string>,
): { nodes: NodeInstance[]; edges: Edge[] } => {
  const balancers = routes.map(({ name, workloads }) => {
    const node: NodeInstance = {
      id: idFactory(),
      componentId: INGRESS_COMPONENT_ID,
      replicas: 1,
      label: name,
      provenance: { componentId: ASSUMED, replicas: ASSUMED },
    };
    const backendEdges = workloads.flatMap((workload) => {
      const targetNodeId = nodeIdByWorkload.get(workload);
      return targetNodeId ? [buildPassThroughEdge(idFactory, node.id, targetNodeId)] : [];
    });
    return { node, backendEdges: splitEvenly(backendEdges) };
  });
  const clientEdges = balancers.map(({ node }) =>
    buildPassThroughEdge(idFactory, clientNodeId, node.id),
  );

  return {
    nodes: balancers.map(({ node }) => node),
    edges: [...splitEvenly(clientEdges), ...balancers.flatMap(({ backendEdges }) => backendEdges)],
  };
};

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
 * `skipped` names each object that is not on the board, as Kubernetes' own
 * `"kind/name"`, with the reason. Not a failure: invariant 6 asks that the
 * design which DOES get built runs, not that nothing was left out.
 */
export function importManifests(
  idFactory: () => string,
  manifestText: string,
  /**
   * Optional, as it is for `importTraces`: the topology needs no registry. With
   * one, the import also gives a workload at a rate that the design holds.
   */
  components?: ReadonlyMap<string, ComponentDefinition>,
): ImportResult {
  const { resources, unread } = readManifests(manifestText);
  const workloads = resources.filter(isK8sWorkload);

  const nodeIdByWorkload = new Map<K8sWorkloadResource, string>();
  const roleByWorkload = new Map<K8sWorkloadResource, WorkloadComponent["role"]>();
  const skipped: Skipped[] = unread.map(buildSkippedUnread);
  const nodes: NodeInstance[] = [];

  workloads.forEach((workload) => {
    const component = findWorkloadComponent(workload);
    if (!component) {
      skipped.push({
        label: `${workload.kind}/${workload.metadata.name}`,
        reason: NOT_PLACED.unknownImage,
      });
      return;
    }

    const nodeId = idFactory();
    nodeIdByWorkload.set(workload, nodeId);
    roleByWorkload.set(workload, component.role);
    nodes.push({
      id: nodeId,
      componentId: component.componentId,
      // Kubernetes' own default when a Deployment/StatefulSet omits it.
      replicas: workload.spec.replicas ?? 1,
      label: workload.metadata.name,
      provenance: {
        ...(component.isAssumed ? { componentId: ASSUMED } : {}),
        replicas: { source: "derived" },
      },
    });
  });

  // An Ingress is on the board as a load balancer. One that names no placed workload is not.
  const ingressRoutes = findIngressRoutes(resources, nodeIdByWorkload);
  ingressRoutes
    .filter((route) => route.workloads.length === 0)
    .forEach(({ name }) => {
      skipped.push({ label: `Ingress/${name}`, reason: NOT_PLACED.ingressWithoutWorkload });
    });

  const inferredEdges = buildDirectedEdges(
    inferEdges(resources),
    roleByWorkload,
    new Set(findExposedWorkloads(resources)),
  );
  const workloadEdges: Edge[] = inferredEdges.flatMap((inferred) => {
    const fromNodeId = nodeIdByWorkload.get(inferred.from);
    const toNodeId = nodeIdByWorkload.get(inferred.to);
    // Either endpoint may have been skipped above, and an edge cannot name a
    // node that was never created.
    if (!fromNodeId || !toNodeId) return [];

    return [
      {
        ...buildPassThroughEdge(idFactory, fromNodeId, toNodeId),
        mode: inferred.mode,
        ...(inferred.provenance ? { provenance: inferred.provenance } : {}),
      },
    ];
  });

  const clientNodeId = idFactory();
  const routed = ingressRoutes.filter((route) => route.workloads.length > 0);
  // With no Ingress on the board, the client calls a workload directly.
  const buildDirectEntry = (): { nodes: NodeInstance[]; edges: Edge[] } => {
    const entry = findFrontDoor(resources, inferredEdges, [...nodeIdByWorkload.keys()]);
    const edges = entry.workloads.flatMap((workload) => {
      const targetNodeId = nodeIdByWorkload.get(workload);
      if (!targetNodeId) return [];

      return [
        {
          ...buildPassThroughEdge(idFactory, clientNodeId, targetNodeId),
          ...(entry.isAssumed ? { provenance: { to: ASSUMED } } : {}),
        },
      ];
    });
    return { nodes: [], edges };
  };
  const entry =
    routed.length > 0
      ? buildIngressNodes(idFactory, clientNodeId, routed, nodeIdByWorkload)
      : buildDirectEntry();

  const placed: Design = {
    title: "Imported design",
    nodes: [
      { id: clientNodeId, componentId: CLIENT_COMPONENT_ID, replicas: 1 },
      ...entry.nodes,
      ...nodes,
    ],
    edges: [...workloadEdges, ...entry.edges],
  };

  // No `layout`, deliberately. A position is a fact about a BOARD — how big a
  // card is, what its name and marks add to it — and none of that is knowable
  // here. `/import` lays the design out on arrival, which is the only place it
  // is ever opened. scope-layered-layout
  const design: Design = placed;

  // A manifest states desired state, never observed behaviour: there is no
  // duration anywhere in a Deployment. Empty rather than optional, so a reader
  // handles one shape for both importers.
  const result: ImportResult = { design, skipped, serviceTimes: [], untimed: [] };
  if (!components) return result;

  // A manifest states no rate either. `registryVersion` pins a recorded run,
  // and this solve records none.
  const atClient = buildDefaultWorkload(clientNodeId);
  const rps = findHighestHoldingRps(
    { design, workload: atClient, registryVersion: "import" },
    components,
  );

  return { ...result, workload: { ...atClient, rps, provenance: { rps: ASSUMED } } };
}
