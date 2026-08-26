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
 * Deployment (`docs/MILESTONE-11.md`, which also has why `cockroach` sits
 * under `storage.nosql`).
 */

interface ImageMapping {
  componentId: string;
  /** Case-insensitive substring match against a container's `image`. */
  hints: readonly string[];
}

const IMAGE_MAPPINGS: readonly ImageMapping[] = [
  { componentId: "storage.sql", hints: ["postgres", "mysql", "mariadb"] },
  {
    componentId: "storage.nosql",
    hints: ["mongo", "cassandra", "cockroach", "dynamodb"],
  },
  { componentId: "storage.search", hints: ["elasticsearch", "opensearch"] },
  { componentId: "storage.vector", hints: ["weaviate", "milvus", "qdrant", "chroma"] },
  { componentId: "cache.redis", hints: ["redis", "memcached"] },
  { componentId: "stream.log", hints: ["kafka", "kinesis", "pulsar"] },
  { componentId: "queue.broker", hints: ["rabbitmq", "activemq", "sqs", "nats", "beanstalkd"] },
];

/**
 * A Deployment's own semantics already match this: stateless, horizontally
 * scalable, does work. Most real ones run a team's own image, which matches
 * nothing in `IMAGE_MAPPINGS`, so this is the common case rather than a corner.
 */
const DEPLOYMENT_DEFAULT_COMPONENT = "compute.app_server";

const containerImages = (workload: K8sWorkloadResource): string[] =>
  workload.spec.template.spec.containers.flatMap((container) =>
    container.image ? [container.image.toLowerCase()] : [],
  );

const matchByImage = (workload: K8sWorkloadResource): string | undefined => {
  const images = containerImages(workload);
  return IMAGE_MAPPINGS.find((mapping) =>
    mapping.hints.some((hint) => images.some((image) => image.includes(hint))),
  )?.componentId;
};

/**
 * The component id a workload maps to, or `undefined` if nothing fits — never
 * invented, per invariant 9's closed archetype set. A caller reports it rather
 * than this function guessing on its behalf.
 *
 * A `StatefulSet` carries no default the way a `Deployment` does: the kind says
 * the workload is stateful without saying WHICH kind of stateful thing it is,
 * and `storage.nosql` for every unrecognised one is exactly that invention.
 */
export const workloadComponentId = (workload: K8sWorkloadResource): string | undefined => {
  const byImage = matchByImage(workload);
  if (byImage) return byImage;

  return workload.kind === "Deployment" ? DEPLOYMENT_DEFAULT_COMPONENT : undefined;
};
