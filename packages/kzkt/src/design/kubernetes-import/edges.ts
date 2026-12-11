import { isK8sWorkload } from "./manifest";

import type { K8sResource, K8sServiceResource, K8sWorkloadResource } from "./manifest";

/**
 * Which workload names which, from two facts a manifest set states outright: a
 * `Service`'s selector names which workload it fronts, and a container's env
 * var naming that Service names who reaches it. Terraform gives neither.
 *
 * A reference is not yet an edge. It says that `from` holds the address of
 * `to`, and `import-manifests.ts` decides the direction and the mode: a
 * workload holds the address of a broker to publish and to consume.
 */

export interface InferredWorkloadEdge {
  /** The workload whose env names the Service. */
  from: K8sWorkloadResource;
  /** A workload behind that Service. */
  to: K8sWorkloadResource;
}

const getPodLabels = (workload: K8sWorkloadResource): Record<string, string> =>
  workload.spec.template.metadata?.labels ?? {};

/**
 * Every key the selector names must be on the pod template with the same value.
 * An empty or absent selector matches NOTHING rather than everything by vacuous
 * truth — a headless Service with externally-managed endpoints, say.
 */
const isSelectorMatching = (
  selector: Record<string, string> | undefined,
  labels: Record<string, string>,
): boolean => {
  const entries = Object.entries(selector ?? {});
  return entries.length > 0 && entries.every(([key, value]) => labels[key] === value);
};

const findWorkloadsFrontedBy = (
  service: K8sServiceResource,
  workloads: readonly K8sWorkloadResource[],
): K8sWorkloadResource[] =>
  workloads.filter((workload) => isSelectorMatching(service.spec.selector, getPodLabels(workload)));

/**
 * The same resolution `inferEdges` uses, reachable by a Service's name — which
 * is what an `Ingress` rule's backend gives. A name matching no Service
 * resolves to nothing.
 */
export const findWorkloadsFor = (
  serviceName: string,
  resources: readonly K8sResource[],
): K8sWorkloadResource[] => {
  const service = resources.find(
    (resource): resource is K8sServiceResource =>
      resource.kind === "Service" && resource.metadata.name === serviceName,
  );
  if (!service) return [];

  return findWorkloadsFrontedBy(service, resources.filter(isK8sWorkload));
};

/**
 * Whether a value holds this Service name in the position of a host.
 *
 * A plain substring test made the Service `ad` a dependency of each workload
 * whose env held those two letters (A52). The name must start the value or
 * follow `//`, `@`, `=` or a separator, and the value must end there or go on
 * with a port, a dot, a path or a separator. Phase 57, decision 11.
 */
const buildHostPattern = (serviceName: string): RegExp => {
  const literal = serviceName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|//|[@=,;\\s])${literal}(?=$|[:./,;\\s])`);
};

const getEnvValues = (workload: K8sWorkloadResource): string[] =>
  workload.spec.template.spec.containers.flatMap((container) =>
    (container.env ?? []).flatMap((variable) => (variable.value ? [variable.value] : [])),
  );

/**
 * Every workload-to-workload edge this manifest set states, deduplicated by
 * pair of workloads: naming the same Service in three env vars is one edge.
 *
 * A Service matching no workload contributes none, and one matching several
 * contributes an edge to each — Phase 8 has why.
 */
export const inferEdges = (resources: readonly K8sResource[]): InferredWorkloadEdge[] => {
  const workloads = resources.filter(isK8sWorkload);
  const services = resources.filter(
    (resource): resource is K8sServiceResource => resource.kind === "Service",
  );

  const seen = new Set<string>();
  const edges: InferredWorkloadEdge[] = [];

  services.forEach((service) => {
    const fronted = findWorkloadsFrontedBy(service, workloads);
    if (fronted.length === 0) return;

    const namesService = buildHostPattern(service.metadata.name);

    workloads.forEach((caller) => {
      const hasServiceReference = getEnvValues(caller).some((value) => namesService.test(value));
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
