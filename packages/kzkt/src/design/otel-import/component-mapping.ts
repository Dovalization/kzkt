/**
 * Which registry component a span's dependency attributes identify. A datastore
 * or broker usually emits no span of its own, so it is identified from the
 * CLIENT side by the attributes OTel standardises for exactly that.
 *
 * Every value below was checked against the OpenTelemetry semantic-conventions
 * registry, which two facts made necessary. `db.system` was renamed to
 * `db.system.name` between semconv v1.24.0 and v1.33.0, several values moving
 * to `<vendor>.<product>` in the same change (`dynamodb` → `aws.dynamodb`; SQL
 * Server is `microsoft.sql_server`, never `mssql`) — instrumentation adopts a
 * rename over years, so both names and both vocabularies are read. And
 * `messaging.system` is still "Development" stability where `db.system.name`
 * is "Stable", so it is the likelier of the two to move next.
 */

interface SystemMapping {
  componentId: string;
  systems: readonly string[];
}

/**
 * Old and current `db.system(.name)` values sit side by side per database
 * rather than in separate tables, since a lookup does not care which
 * vocabulary a given export speaks.
 *
 * **No `storage.vector` entry, on purpose.** No vector database (Milvus,
 * Weaviate, Qdrant, Pinecone, Chroma, pgvector) has a registered
 * `db.system.name` value. The enum is extensible, but a custom string has no
 * spec behind its spelling the way every value here does — unlike the
 * Kubernetes importer's image hints, which trade on a project's own published
 * image name. Revisit if one ever registers a value.
 */
const DB_SYSTEM_MAPPINGS: readonly SystemMapping[] = [
  {
    componentId: "storage.sql",
    systems: [
      "postgresql",
      "mysql",
      "mariadb",
      "mssql",
      "microsoft.sql_server",
      "oracle",
      "oracle.db",
    ],
  },
  {
    componentId: "storage.nosql",
    systems: [
      "mongodb",
      "cassandra",
      "cosmosdb",
      "azure.cosmosdb",
      "dynamodb",
      "aws.dynamodb",
      "couchbase",
      "neo4j",
      "hbase",
    ],
  },
  { componentId: "storage.search", systems: ["elasticsearch", "opensearch"] },
  // Redis is instrumented as a database call: `db.system(.name): redis`, never
  // a `messaging.system` value.
  { componentId: "cache.redis", systems: ["redis", "memcached"] },
];

const MESSAGING_SYSTEM_MAPPINGS: readonly SystemMapping[] = [
  { componentId: "stream.log", systems: ["kafka", "pulsar"] },
  {
    componentId: "queue.broker",
    systems: ["rabbitmq", "activemq", "rocketmq", "aws_sqs", "gcp_pubsub", "servicebus"],
  },
];

/** What every plain service gets: no per-service signal distinguishes one from
 *  another the way an image name sometimes does. */
export const DEFAULT_SERVICE_COMPONENT_ID = "compute.app_server";

/** In order: the current name first, then the deprecated alias. */
const DB_SYSTEM_ATTRIBUTES = ["db.system.name", "db.system"];
const MESSAGING_SYSTEM_ATTRIBUTE = "messaging.system";

export interface DependencyMapping {
  /** A call to a store is a request. A message through a broker is not. */
  kind: "database" | "messaging";
  /** The raw value, whichever attribute it came from. Read back to name what
   *  was skipped when `componentId` is `undefined`. */
  system: string;
  /** `undefined` when `system` is unrecognised — reportable, never guessed
   *  into an eighth archetype (invariant 9). */
  componentId: string | undefined;
}

const findComponentIdFor = (
  system: string,
  mappings: readonly SystemMapping[],
): string | undefined => mappings.find((mapping) => mapping.systems.includes(system))?.componentId;

const findFirstPresentAttribute = (
  attributes: Readonly<Record<string, string>>,
  keys: readonly string[],
): string | undefined => keys.map((key) => attributes[key]).find((value) => value !== undefined);

/**
 * `undefined` means this span made no claim to be a dependency call — the
 * common case, and not reportable. A `DependencyMapping` whose `componentId` is
 * `undefined` is the reportable one: the span named a system, and this table
 * has nothing for it.
 */
export function getDependencyMapping(
  attributes: Readonly<Record<string, string>>,
): DependencyMapping | undefined {
  const dbSystem = findFirstPresentAttribute(attributes, DB_SYSTEM_ATTRIBUTES);
  if (dbSystem) {
    return {
      kind: "database",
      system: dbSystem,
      componentId: findComponentIdFor(dbSystem, DB_SYSTEM_MAPPINGS),
    };
  }

  const messagingSystem = attributes[MESSAGING_SYSTEM_ATTRIBUTE];
  if (messagingSystem) {
    return {
      kind: "messaging",
      system: messagingSystem,
      componentId: findComponentIdFor(messagingSystem, MESSAGING_SYSTEM_MAPPINGS),
    };
  }

  return undefined;
}

/** The current attribute first, then the name that it replaced. */
const MESSAGING_OPERATION_ATTRIBUTES = ["messaging.operation.type", "messaging.operation"];

/** What a messaging span did: `publish`, `receive`, `process`. Absent when the span does not say. */
export const getMessagingOperation = (
  attributes: Readonly<Record<string, string>>,
): string | undefined => findFirstPresentAttribute(attributes, MESSAGING_OPERATION_ATTRIBUTES);
