import type { K8sWorkloadResource } from "./manifest";

/**
 * Which registry component a workload becomes, matched against a container's
 * own image name — a short lookup table, never a vendor catalog.
 */

export interface WorkloadComponent {
  componentId: string;
  /** What the edges of the workload are (ADR-040). */
  role: "service" | "store" | "broker";
  /** The input does not say it: no image is the product itself (ADR-040). */
  isAssumed: boolean;
}

interface ImageMapping {
  componentId: string;
  role: WorkloadComponent["role"];
  /** The names of the product, as one part of an image name writes them. */
  hints: readonly string[];
}

const IMAGE_MAPPINGS: readonly ImageMapping[] = [
  {
    componentId: "sql-store",
    role: "store",
    hints: ["postgres", "postgresql", "mysql", "mariadb"],
  },
  {
    componentId: "nosql-store",
    role: "store",
    hints: ["mongo", "mongodb", "cassandra", "cockroach", "cockroachdb", "dynamodb"],
  },
  { componentId: "search-index", role: "store", hints: ["elasticsearch", "opensearch"] },
  {
    componentId: "vector-store",
    role: "store",
    hints: ["weaviate", "milvus", "qdrant", "chroma", "chromadb"],
  },
  {
    componentId: "cache",
    role: "store",
    hints: ["redis", "valkey", "keydb", "dragonfly", "dragonflydb", "memcached"],
  },
  { componentId: "event-stream", role: "broker", hints: ["kafka", "kinesis", "pulsar"] },
  {
    componentId: "queue",
    role: "broker",
    hints: ["rabbitmq", "activemq", "sqs", "nats", "beanstalkd"],
  },
];

/**
 * A Deployment's own semantics already match this: stateless, horizontally
 * scalable, does work. Most real ones run a team's own image, which matches
 * nothing in `IMAGE_MAPPINGS`, so this is the common case rather than a corner.
 */
const DEPLOYMENT_DEFAULT_COMPONENT = "app-server";

interface ImageName {
  name: string;
  /** Empty where the image states none. A digest is not one. */
  tag: string;
}

/** The host of the registry and the folder say who publishes an image, and not what it is. */
const parseImageName = (image: string): ImageName => {
  const [reference = ""] = image.toLowerCase().split("@");
  const [name = "", tag = ""] = (reference.split("/").at(-1) ?? "").split(":");
  return { name, tag };
};

const listParts = (text: string): string[] => text.split(/[-_.]/);

/**
 * From the strongest sign to the weakest: the name is the product, the name has it as a part, and
 * the tag has it, as in `demo:3.0.0-kafka`. Only the first one is not a guess, because an exporter
 * or a consumer has the product in its name too.
 */
const matchByImage = (workload: K8sWorkloadResource): WorkloadComponent | undefined => {
  const images = workload.spec.template.spec.containers.flatMap(({ image }) =>
    image ? [parseImageName(image)] : [],
  );
  const findNamedBy = (parts: readonly string[]): ImageMapping | undefined =>
    IMAGE_MAPPINGS.find(({ hints }) => hints.some((hint) => parts.includes(hint)));

  const named = findNamedBy(images.map(({ name }) => name));
  const mapping =
    named ??
    findNamedBy(images.flatMap(({ name }) => listParts(name))) ??
    findNamedBy(images.flatMap(({ tag }) => listParts(tag)));

  return (
    mapping && {
      componentId: mapping.componentId,
      role: mapping.role,
      isAssumed: named === undefined,
    }
  );
};

/**
 * The component a workload maps to, or `undefined` if nothing fits — never
 * invented, per invariant 9's closed archetype set. A caller reports it rather
 * than this function guessing on its behalf.
 *
 * A `StatefulSet` carries no default the way a `Deployment` does: the kind says
 * the workload is stateful without saying WHICH kind of stateful thing it is,
 * and `nosql-store` for every unrecognised one is exactly that invention.
 */
export const findWorkloadComponent = (
  workload: K8sWorkloadResource,
): WorkloadComponent | undefined => {
  const byImage = matchByImage(workload);
  if (byImage) return byImage;

  return workload.kind === "Deployment"
    ? { componentId: DEPLOYMENT_DEFAULT_COMPONENT, role: "service", isAssumed: true }
    : undefined;
};
