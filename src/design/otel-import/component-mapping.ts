/**
 * Which registry component a span's dependency attributes identify, or none
 * at all.
 *
 * A datastore or a broker usually has no span of its own — Postgres does not
 * emit OTel spans — so it is identified purely from the CLIENT side, by the
 * semantic-convention attributes OTel standardizes specifically to say what
 * kind of thing is being called: `db.system`/`db.system.name` for a database
 * call, `messaging.system` for a messaging one. Exact match against a
 * closed, standardized vocabulary, unlike
 * `kubernetes-import/component-mapping.ts`'s substring match against an
 * arbitrary container image tag.
 *
 * Verified against the current OpenTelemetry semantic-conventions registry
 * (opentelemetry.io/docs/specs/semconv/registry/attributes/{db,messaging}/)
 * rather than left as recollection — worth restating why that mattered here:
 * `db.system` was renamed to `db.system.name` between semconv v1.24.0 and
 * v1.33.0, and several values moved to a `<vendor>.<product>` pattern in the
 * same change (`oracle` → `oracle.db`, `dynamodb` → `aws.dynamodb`, SQL
 * Server is `microsoft.sql_server`, never `mssql`). `db.system` itself
 * "still exists as an older alias" per that same registry — instrumentation
 * libraries adopt a renamed attribute over years, not on the spec's own
 * release date, so real trace data plausibly carries either name for a long
 * time yet. Both are checked below, old value vocabulary included, rather
 * than assuming every export already speaks the current spelling.
 *
 * `messaging.system` was not renamed and every value this file uses was
 * confirmed against the same registry — but the attribute's own maturity is
 * lower: OTel still classifies the whole `messaging.system` enum as
 * "Development" stability, not yet "Stable" the way `db.system.name` is.
 * Worth knowing if a future value here turns out to have moved: this one
 * hasn't stabilized yet, so it is the more likely of the two to.
 */

interface SystemMapping {
  componentId: string;
  systems: readonly string[];
}

/**
 * `storage.sql`/`storage.nosql` split on the registry's own distinction —
 * `storage.sql` doesn't shard, `storage.nosql` doesn't give cross-shard
 * transactions (`registry/components/sql-store.yaml`/`nosql-store.yaml`) —
 * the same split `kubernetes-import/component-mapping.ts` had to be
 * corrected to make while this file was being written: postgres, mysql and
 * mariadb had been resolving to `storage.nosql` since before `storage.sql`
 * existed, and nothing had updated that table when it landed.
 *
 * Old and current `db.system(.name)` values are listed side by side per
 * database, not in separate tables — a lookup by value doesn't care which
 * vocabulary a given export happens to speak, only that this table
 * recognizes it.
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
      "elasticsearch",
      "opensearch",
      "neo4j",
      "hbase",
    ],
  },
  // Redis calls are instrumented as database calls, not messaging ones —
  // `db.system(.name): redis` is the real signal, not a `messaging.system`
  // value.
  { componentId: "cache.redis", systems: ["redis", "memcached"] },
];

const MESSAGING_SYSTEM_MAPPINGS: readonly SystemMapping[] = [
  { componentId: "stream.log", systems: ["kafka", "pulsar"] },
  {
    componentId: "queue.broker",
    systems: ["rabbitmq", "activemq", "rocketmq", "aws_sqs", "gcp_pubsub", "servicebus"],
  },
];

/** A `Deployment`'s own semantics already match this, absent a more specific
 *  hint — `kubernetes-import/component-mapping.ts`'s `DEPLOYMENT_DEFAULT_COMPONENT`,
 *  and the same status every plain service gets here: no per-service signal
 *  distinguishes one from another the way an image name sometimes does. */
export const DEFAULT_SERVICE_COMPONENT_ID = "compute.app_server";

/**
 * Checked in this order — `db.system.name` first, since it's the current
 * name, `db.system` as the deprecated alias real exports may still carry.
 */
const DB_SYSTEM_ATTRIBUTES = ["db.system.name", "db.system"];
const MESSAGING_SYSTEM_ATTRIBUTE = "messaging.system";

export interface DependencyMapping {
  /** The raw system value, whichever attribute key it was read from —
   *  always present — read back when `componentId` is `undefined` to name
   *  what was skipped. */
  system: string;
  /** `undefined` when `system` isn't recognized — reportable, never guessed
   *  into an eighth archetype, same as an unmapped `StatefulSet` in Phase 8. */
  componentId: string | undefined;
}

const componentIdForSystem = (
  system: string,
  mappings: readonly SystemMapping[],
): string | undefined => mappings.find((mapping) => mapping.systems.includes(system))?.componentId;

const firstPresentAttribute = (
  attributes: Readonly<Record<string, string>>,
  keys: readonly string[],
): string | undefined => keys.map((key) => attributes[key]).find((value) => value !== undefined);

/**
 * Whether a span's attributes name a dependency at all, and what it mapped
 * to if so.
 *
 * `undefined` means this span made no claim to be a dependency call — the
 * common case, and not reportable: nothing here ever claimed to place a node
 * for a plain service-to-service span. A `DependencyMapping` with
 * `componentId: undefined` is the different, reportable case: the span DID
 * name a database or messaging system, and this table has nothing for it.
 */
export function dependencyMappingFor(
  attributes: Readonly<Record<string, string>>,
): DependencyMapping | undefined {
  const dbSystem = firstPresentAttribute(attributes, DB_SYSTEM_ATTRIBUTES);
  if (dbSystem)
    return { system: dbSystem, componentId: componentIdForSystem(dbSystem, DB_SYSTEM_MAPPINGS) };

  const messagingSystem = attributes[MESSAGING_SYSTEM_ATTRIBUTE];
  if (messagingSystem) {
    return {
      system: messagingSystem,
      componentId: componentIdForSystem(messagingSystem, MESSAGING_SYSTEM_MAPPINGS),
    };
  }

  return undefined;
}
