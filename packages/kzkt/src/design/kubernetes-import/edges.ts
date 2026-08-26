import { isK8sWorkload } from "./manifest";

import type { K8sResource, K8sServiceResource, K8sWorkloadResource } from "./manifest";

/**
 * WorkloadInput-to-workload edges, from two facts a manifest set states outright: a
 * `Service`'s selector names which workload it fronts, and a container's env
 * var naming that Service names who calls it. Terraform gives neither.
 */

export interface InferredWorkloadEdge {
  from: K8sWorkloadResource;
  to: K8sWorkloadResource;
}

const podLabels = (workload: K8sWorkloadResource): Record<string, string> =>
  workload.spec.template.metadata?.labels ?? {};

/**
 * Every key the selector names must be on the pod template with the same value.
 * An empty or absent selector matches NOTHING rather than everything by vacuous
 * truth — a headless Service with externally-managed endpoints, say.
 */
const selectorMatches = (
  selector: Record<string, string> | undefined,
  labels: Record<string, string>,
): boolean => {
  const entries = Object.entries(selector ?? {});
  return entries.length > 0 && entries.every(([key, value]) => labels[key] === value);
};

const workloadsFrontedBy = (
  service: K8sServiceResource,
  workloads: readonly K8sWorkloadResource[],
): K8sWorkloadResource[] =>
  workloads.filter((workload) => selectorMatches(service.spec.selector, podLabels(workload)));

/**
 * The same resolution `inferEdges` uses, reachable by a Service's name — which
 * is what an `Ingress` rule's backend gives. A name matching no Service
 * resolves to nothing.
 */
export const workloadsForService = (
  serviceName: string,
  resources: readonly K8sResource[],
): K8sWorkloadResource[] => {
  const service = resources.find(
    (resource): resource is K8sServiceResource =>
      resource.kind === "Service" && resource.metadata.name === serviceName,
  );
  if (!service) return [];

  return workloadsFrontedBy(service, resources.filter(isK8sWorkload));
};

const envValues = (workload: K8sWorkloadResource): string[] =>
  workload.spec.template.spec.containers.flatMap((container) =>
    (container.env ?? []).flatMap((variable) => (variable.value ? [variable.value] : [])),
  );

/**
 * Every workload-to-workload edge this manifest set states, deduplicated by
 * pair of workloads: naming the same Service in three env vars is one edge.
 *
 * A Service matching no workload contributes none, and one matching several
 * contributes an edge to each — `docs/MILESTONE-8.md` has why.
 */
export const inferEdges = (resources: readonly K8sResource[]): InferredWorkloadEdge[] => {
  const workloads = resources.filter(isK8sWorkload);
  const services = resources.filter(
    (resource): resource is K8sServiceResource => resource.kind === "Service",
  );

  const seen = new Set<string>();
  const edges: InferredWorkloadEdge[] = [];

  services.forEach((service) => {
    const fronted = workloadsFrontedBy(service, workloads);
    if (fronted.length === 0) return;

    workloads.forEach((caller) => {
      const hasServiceReference = envValues(caller).some((value) =>
        value.includes(service.metadata.name),
      );
      if (!hasServiceReference) return;

      fronted.forEach((toWorkload) => {
        if (toWorkload === caller) return;

        const key = `${caller.metadata.name}->${toWorkload.metadata.name}`;
        if (seen.has(key)) return;

        seen.add(key);
        edges.push({ from: caller, to: toWorkload });
      });
    });
  });

  return edges;
};
