import { isK8sWorkload } from "./manifest";

import type { K8sResource, K8sServiceResource, K8sWorkloadResource } from "./manifest";

/**
 * Workload-to-workload edges, inferred from two structural facts a manifest
 * set states outright rather than implies: a `Service`'s selector names
 * which workload it fronts, and a container's env var naming that Service —
 * commonly a bare hostname or a connection string embedding one — names who
 * calls it. Terraform mostly cannot give either; Kubernetes gives both.
 */

export interface InferredEdge {
  from: K8sWorkloadResource;
  to: K8sWorkloadResource;
}

const podLabels = (workload: K8sWorkloadResource): Record<string, string> =>
  workload.spec.template.metadata?.labels ?? {};

/**
 * Whether a Service's selector is satisfied by a workload's own pod labels —
 * every key the selector names must be present on the pod template with the
 * same value. An empty or absent selector matches nothing: a Service routing
 * by no label routes to nothing this pipeline can name (a headless Service
 * with an externally-managed endpoint, say), rather than matching every
 * workload by vacuous truth.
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
 * The same resolution `inferEdges` uses internally, reachable by a Service's
 * own name — what an `Ingress` rule's backend names, and the entry point this
 * pipeline has no other way to ask about. A name matching no Service in this
 * set resolves to nothing, the same silent absence `inferEdges` gives an
 * unmatched Service.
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
 * caller/callee pair — a workload naming the same Service in three env vars
 * across two containers is still one edge, the same way a hand-drawn one
 * would be.
 *
 * A Service matching no workload in this set (its backend was not part of
 * the upload, or it routes outside the cluster entirely) contributes no
 * edges — not an error, just nothing this pipeline can connect. Likewise a
 * Service matching MORE than one workload contributes an edge to each: an
 * unusual shape in practice, but a real one, and picking one match over
 * another would be inventing a preference the manifest never stated.
 */
export const inferEdges = (resources: readonly K8sResource[]): InferredEdge[] => {
  const workloads = resources.filter(isK8sWorkload);
  const services = resources.filter(
    (resource): resource is K8sServiceResource => resource.kind === "Service",
  );

  const seen = new Set<string>();
  const edges: InferredEdge[] = [];

  services.forEach((service) => {
    const callees = workloadsFrontedBy(service, workloads);
    if (callees.length === 0) return;

    workloads.forEach((caller) => {
      const hasServiceReference = envValues(caller).some((value) =>
        value.includes(service.metadata.name),
      );
      if (!hasServiceReference) return;

      callees.forEach((callee) => {
        if (callee === caller) return;

        const key = `${caller.metadata.name}->${callee.metadata.name}`;
        if (seen.has(key)) return;

        seen.add(key);
        edges.push({ from: caller, to: callee });
      });
    });
  });

  return edges;
};
