/**
 * The names a design file keeps and the model has changed.
 *
 * A design file at `sdc/design@7` carries its keys as they were written. The model uses the new
 * names. This table is the boundary: the read side turns file names into model names, and the
 * write side turns model names back, so the bytes on disk do not change.
 *
 * A row names the object that holds the key by its path from the document root, with the model's
 * names (each row uses the new names of the rows above it). `*` stands for each key of a mapping.
 */

export interface KeyRenameRow {
  where: readonly string[];
  /** The key as the file spells it. */
  from: string;
  /** The key as the model spells it. */
  to: string;
}

export interface ValueRenameRow {
  where: readonly string[];
  key: string;
  /** File value to model value. The key holds one string or an array of strings. */
  values: Readonly<Record<string, string>>;
  /**
   * The row applies only where the object above the holder has this key with this value, in the
   * model's names. It exists because a value can mean something only for one kind of node.
   */
  onlyIfParentHolds?: { key: string; value: string };
}

export type SdcRenameRow = KeyRenameRow | ValueRenameRow;

export const SDC_RENAMES: readonly SdcRenameRow[] = [
  { where: ["nodes", "*"], from: "component", to: "componentId" },
  { where: ["nodes", "*", "provenance"], from: "component", to: "componentId" },
  { where: ["nodes", "*", "params"], from: "rpsPerReplica", to: "replicaCapacityRps" },
  { where: ["nodes", "*", "provenance"], from: "rpsPerReplica", to: "replicaCapacityRps" },
  { where: ["nodes", "*", "params"], from: "queueDepth", to: "queueCapacity" },
  { where: ["nodes", "*", "provenance"], from: "queueDepth", to: "queueCapacity" },
  { where: ["nodes", "*", "params"], from: "shardCount", to: "shards" },
  { where: ["nodes", "*", "provenance"], from: "shardCount", to: "shards" },
  { where: ["nodes", "*", "observed"], from: "p50Ms", to: "latencyP50Ms" },
  { where: ["nodes", "*", "observed"], from: "p50LowMs", to: "latencyP50LowMs" },
  { where: ["nodes", "*", "observed"], from: "p50HighMs", to: "latencyP50HighMs" },
  { where: ["nodes", "*", "observed"], from: "p99Ms", to: "latencyP99Ms" },
  { where: ["nodes", "*", "observed"], from: "requests", to: "requestCount" },
  { where: ["edges", "*", "from"], from: "node", to: "nodeId" },
  { where: ["edges", "*", "to"], from: "node", to: "nodeId" },
  { where: ["edges", "*"], from: "share", to: "trafficShare" },
  { where: ["edges", "*", "fanout"], from: "bySegment", to: "byRequestClass" },
  { where: ["edges", "*", "trafficShare"], from: "bySegment", to: "byRequestClass" },
  { where: ["edges", "*", "timeoutMs"], from: "bySegment", to: "byRequestClass" },
  { where: ["edges", "*", "retry"], from: "bySegment", to: "byRequestClass" },
  { where: ["edges", "*", "retry"], from: "budget", to: "budgetShare" },
  { where: ["edges", "*", "retry", "default"], from: "budget", to: "budgetShare" },
  { where: ["edges", "*", "retry", "byRequestClass", "*"], from: "budget", to: "budgetShare" },
  { where: ["edges", "*", "circuitBreaker"], from: "openFraction", to: "openShare" },
  { where: ["edges", "*", "circuitBreaker"], from: "errorThreshold", to: "errorRateThreshold" },
  { where: ["groups", "*"], from: "children", to: "childIds" },
  { where: ["groups", "*"], from: "parent", to: "parentId" },
  { where: ["workload"], from: "segments", to: "requestClasses" },
  { where: ["workload", "profiles", "*"], from: "segments", to: "requestClasses" },
  { where: ["workload", "requestClasses", "*"], from: "source", to: "entryNodeId" },
  {
    where: ["workload", "profiles", "*", "requestClasses", "*"],
    from: "source",
    to: "entryNodeId",
  },
  { where: ["workload", "requestClasses", "*"], from: "rate", to: "traffic" },
  { where: ["workload", "profiles", "*", "requestClasses", "*"], from: "rate", to: "traffic" },
  { where: ["routes", "*"], from: "via", to: "waypoints" },
  {
    where: ["edges", "*"],
    key: "fallback",
    values: { stale_cache: "stale-cache", default_value: "default-value", shed: "fail" },
  },
  { where: ["groups", "*"], key: "tags", values: { trust_zone: "trust-zone" } },
  {
    where: ["nodes", "*"],
    key: "componentId",
    values: {
      "net.api_gateway": "api-gateway",
      "compute.app_server": "app-server",
      "cache.redis": "cache",
      "cache.cdn": "cdn",
      "traffic.client": "client",
      "storage.archive": "cold-storage",
      "stream.log": "event-stream",
      "storage.keyvalue": "keyvalue-store",
      "net.load_balancer": "load-balancer",
      "storage.nosql": "nosql-store",
      "storage.object": "object-store",
      "stream.topic": "pubsub-topic",
      "queue.broker": "queue",
      "compute.realtime": "realtime-server",
      "storage.search": "search-index",
      "net.sidecar": "sidecar",
      "storage.sql": "sql-store",
      "storage.vector": "vector-store",
      "compute.worker": "worker",
    },
  },
  {
    where: ["nodes", "*", "params"],
    key: "strategy",
    values: { round_robin: "round-robin" },
    onlyIfParentHolds: { key: "componentId", value: "nosql-store" },
  },
];

type PlainObject = Record<string, unknown>;

const isPlainObject = (value: unknown): value is PlainObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A new object with `holder`'s keys in the same order, so the emitted bytes keep their order. */
const renameKeyInPlace = (holder: PlainObject, from: string, to: string): PlainObject => {
  const renamed: PlainObject = {};
  for (const [key, value] of Object.entries(holder)) {
    if (key === to) continue;
    renamed[key === from ? to : key] = value;
  }
  return renamed;
};

/** Applies `change` to each object that `where` reaches, and leaves every other value as it is. */
const buildTreeWithChangedHolders = (
  value: unknown,
  where: readonly string[],
  change: (holder: PlainObject, parent: PlainObject | undefined) => PlainObject,
  parent?: PlainObject,
): unknown => {
  if (!isPlainObject(value)) return value;

  const [step, ...rest] = where;
  if (step === undefined) return change(value, parent);

  const keysToVisit = step === "*" ? Object.keys(value) : [step];
  const visited: PlainObject = { ...value };
  for (const key of keysToVisit) {
    if (key in value) visited[key] = buildTreeWithChangedHolders(value[key], rest, change, value);
  }
  return visited;
};

const mapValue = (value: unknown, values: Readonly<Record<string, string>>): unknown => {
  if (typeof value === "string") return values[value] ?? value;
  if (Array.isArray(value)) return value.map((item) => mapValue(item, values));
  return value;
};

const buildInvertedValues = (values: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(values).map(([fileValue, modelValue]) => [modelValue, fileValue]),
  );

const applyKeyRow = (value: unknown, row: KeyRenameRow, from: string, to: string): unknown =>
  buildTreeWithChangedHolders(value, row.where, (holder) => renameKeyInPlace(holder, from, to));

const applyValueRow = (
  value: unknown,
  row: ValueRenameRow,
  values: Readonly<Record<string, string>>,
): unknown =>
  buildTreeWithChangedHolders(value, row.where, (holder, parent) => {
    const condition = row.onlyIfParentHolds;
    const isAllowed = condition === undefined || parent?.[condition.key] === condition.value;
    return isAllowed && row.key in holder
      ? { ...holder, [row.key]: mapValue(holder[row.key], values) }
      : holder;
  });

/**
 * File names to model names. A key row first drops the model's own key if the file holds it,
 * because that key is unknown at the file's version (FORMAT §4.6), so the file's key wins.
 */
export const readSdcNames = (
  value: unknown,
  rows: readonly SdcRenameRow[] = SDC_RENAMES,
): unknown =>
  rows.reduce<unknown>(
    (current, row) =>
      "from" in row
        ? applyKeyRow(current, row, row.from, row.to)
        : applyValueRow(current, row, row.values),
    value,
  );

/** Model names to file names: the rows in reverse order, each one undone. */
export const writeSdcNames = (
  value: unknown,
  rows: readonly SdcRenameRow[] = SDC_RENAMES,
): unknown =>
  rows.reduceRight<unknown>(
    (current, row) =>
      "from" in row
        ? applyKeyRow(current, row, row.to, row.from)
        : applyValueRow(current, row, buildInvertedValues(row.values)),
    value,
  );

const matchesPrefix = (path: readonly PropertyKey[], where: readonly string[]): boolean =>
  where.every((step, index) => {
    const segment = path[index];
    return typeof segment === "string" && (step === "*" || step === segment);
  });

/**
 * A path into the model, as a path into the file. A problem found in the model must name the key
 * that the person's file holds, so the key rows are undone on the path, last row first.
 */
export const writeSdcPath = (
  path: readonly PropertyKey[],
  rows: readonly SdcRenameRow[] = SDC_RENAMES,
): PropertyKey[] =>
  rows.reduceRight<PropertyKey[]>(
    (current, row) => {
      const isKeyRowOnPath =
        "from" in row && matchesPrefix(current, row.where) && current[row.where.length] === row.to;
      if (!isKeyRowOnPath) return current;
      return current.map((segment, index) => (index === row.where.length ? row.from : segment));
    },
    [...path],
  );
