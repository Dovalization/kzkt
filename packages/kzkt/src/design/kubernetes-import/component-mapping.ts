import type { K8sWorkloadResource } from "./manifest";

/**
 * Which registry component a workload becomes, matched against a container's
 * own image name — a short lookup table, never a vendor catalog.
 *
 * Several components are deliberately unreachable from here.
 * `traffic.client` is always the synthesised entry point; `net.load_balancer`
 * would come from an `Ingress`, which names no image. `compute.worker`,
 * `cache.cdn` and `net.api_gateway` are hand-placement only, because nothing
 * about an image or a resource kind distinguishes a worker from any other
 * Deployment (Phase 11, which also has why `cockroach` sits
 * under `storage.nosql`).
 */

export interface WorkloadComponent {
  componentId: string;
  /**
   * What the edges of the workload are. A store answers a call. A broker holds a
   * message, so each edge at a broker is asynchronous. A service is the default
   * of a Deployment, and the default is a guess. ADR-040
   */
  role: "service" | "store" | "broker";
}

interface ImageMapping extends WorkloadComponent {
  /** Case-insensitive substring match against a container's `image`. */
  hints: readonly string[];
}

const IMAGE_MAPPINGS: readonly ImageMapping[] = [
  { componentId: "storage.sql", role: "store", hints: ["postgres", "mysql", "mariadb"] },
  {
    componentId: "storage.nosql",
    role: "store",
    hints: ["mongo", "cassandra", "cockroach", "dynamodb"],
  },
  { componentId: "storage.search", role: "store", hints: ["elasticsearch", "opensearch"] },
  {
    componentId: "storage.vector",
    role: "store",
    hints: ["weaviate", "milvus", "qdrant", "chroma"],
  },
  {
    componentId: "cache.redis",
    role: "store",
    hints: ["redis", "valkey", "keydb", "dragonfly", "memcached"],
  },
  { componentId: "stream.log", role: "broker", hints: ["kafka", "kinesis", "pulsar"] },
  {
    componentId: "queue.broker",
    role: "broker",
    hints: ["rabbitmq", "activemq", "sqs", "nats", "beanstalkd"],
  },
];

/**
 * A Deployment's own semantics already match this: stateless, horizontally
 * scalable, does work. Most real ones run a team's own image, which matches
 * nothing in `IMAGE_MAPPINGS`, so this is the common case rather than a corner.
 */
const DEPLOYMENT_DEFAULT_COMPONENT = "compute.app_server";

const getContainerImages = (workload: K8sWorkloadResource): string[] =>
  workload.spec.template.spec.containers.flatMap((container) =>
    container.image ? [container.image.toLowerCase()] : [],
  );

const matchByImage = (workload: K8sWorkloadResource): WorkloadComponent | undefined => {
  const images = getContainerImages(workload);
  const mapping = IMAGE_MAPPINGS.find(({ hints }) =>
    hints.some((hint) => images.some((image) => image.includes(hint))),
  );

  return mapping && { componentId: mapping.componentId, role: mapping.role };
};

/**
 * The component a workload maps to, or `undefined` if nothing fits — never
 * invented, per invariant 9's closed archetype set. A caller reports it rather
 * than this function guessing on its behalf.
 *
 * A `StatefulSet` carries no default the way a `Deployment` does: the kind says
 * the workload is stateful without saying WHICH kind of stateful thing it is,
 * and `storage.nosql` for every unrecognised one is exactly that invention.
 */
export const findWorkloadComponent = (
  workload: K8sWorkloadResource,
): WorkloadComponent | undefined => {
  const byImage = matchByImage(workload);
  if (byImage) return byImage;

  return workload.kind === "Deployment"
    ? { componentId: DEPLOYMENT_DEFAULT_COMPONENT, role: "service" }
    : undefined;
};
