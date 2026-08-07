import type { K8sWorkloadResource } from "./manifest";

/**
 * Which registry component a workload becomes, or none at all.
 *
 * The registry's datastore archetype now ships two components —
 * `storage.sql` and `storage.nosql`, since the SQL store landed after this
 * table was first written — plus `cache.redis`, `queue.broker`,
 * `stream.log`, `compute.app_server`. Still a short lookup table rather than
 * a vendor catalog, matched against a container's own image name.
 * `traffic.client` and `net.load_balancer` are never returned here: the
 * former is always the synthesized entry point, the latter (if this pipeline
 * ever needs it) comes from an `Ingress`, which names no container image to
 * match against.
 *
 * `storage.sql`/`storage.nosql` were one bucket here until Phase 10's own
 * research into `db.system` semantic conventions (`docs/MILESTONE-10.md`)
 * surfaced that every relational engine in the list — postgres, mysql,
 * mariadb — had been resolving to `storage.nosql` since before that
 * component existed, and nothing had updated this table when it landed.
 * Split to match the registry's own distinction: `storage.sql` doesn't
 * shard, `storage.nosql` doesn't give cross-shard transactions
 * (`registry/components/sql-store.yaml`/`nosql-store.yaml`). `cockroach`
 * stays under `storage.nosql` on the same call the table already made —
 * CockroachDB is distributed SQL and fits neither component's `doesNot`
 * claims perfectly, and this isn't the phase relitigating that.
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
    hints: ["mongo", "cassandra", "cockroach", "dynamodb", "elasticsearch", "opensearch"],
  },
  { componentId: "cache.redis", hints: ["redis", "memcached"] },
  { componentId: "stream.log", hints: ["kafka", "kinesis", "pulsar"] },
  { componentId: "queue.broker", hints: ["rabbitmq", "activemq", "sqs", "nats", "beanstalkd"] },
];

/**
 * A Deployment's own semantics already match `compute.app_server`:
 * stateless, horizontally-scalable, does work. Absent a more specific image
 * hint, that reading is the one this pipeline is confident enough to state
 * outright — most real Deployments run a team's own image, which matches
 * nothing in `IMAGE_MAPPINGS` and is exactly this common case.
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
 * The registry component id a workload maps to, or `undefined` if nothing
 * fits — never invented, per invariant 9's closed seven-archetype set. A
 * caller sees `undefined` as this workload being unmappable and reports it,
 * rather than this function guessing on its behalf.
 *
 * A `StatefulSet` carries no default the way a `Deployment` does. Kubernetes
 * reaches for a `StatefulSet` specifically for stateful workloads, but
 * WHICH kind of stateful thing it is — a datastore, a broker, something this
 * registry has no archetype for at all — is not answerable from the kind
 * alone. Guessing `storage.nosql` for every unrecognized `StatefulSet` would
 * be exactly the invention invariant 9 rules out; left unmapped and reported
 * instead, the same as an image nothing here recognizes.
 */
export const componentIdFor = (workload: K8sWorkloadResource): string | undefined => {
  const byImage = matchByImage(workload);
  if (byImage) return byImage;

  return workload.kind === "Deployment" ? DEPLOYMENT_DEFAULT_COMPONENT : undefined;
};
