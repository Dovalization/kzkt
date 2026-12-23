import { ComponentDefinition, RegistrySnapshot } from "kzkt/registry/component";
import { describe, expect, it } from "vitest";

import type { z } from "zod";

type Fields = Record<string, unknown>;

type ExpectedIssue = { path: (string | number)[]; message: string };

type Row = { name: string; input: unknown; schema?: z.ZodType; issues: ExpectedIssue[] };

const CITED_FIELDS = [
  "replicaCapacityRps",
  "serviceTimeMs",
  "writeServiceTimeMs",
  "queueCapacity",
  "parallelServers",
  "hitRate",
  "costUnits",
];

/** A p99 equal to the p50 makes the mean exactly 10 ms: 10 requests are in flight at capacity. */
const BASE_FIGURES = {
  replicaCapacityRps: 1000,
  serviceTimeMs: { p50: 10, p99: 10 },
  concurrency: 100,
};

const cite = (fields: string[]) =>
  Object.fromEntries(fields.map((field) => [field, { tier: "estimate" }]));

const listCitedFields = (figures: Fields) =>
  CITED_FIELDS.filter((field) => figures[field] !== undefined);

const BASE_COMPONENT = {
  schema: "kzkt/component@1",
  id: "test.store",
  title: "Test store",
  archetype: "datastore",
  category: "storage",
  summary: "Holds the data for the table tests.",
  ports: { in: [{ key: "queries", label: "Queries" }] },
  params: [],
  baseline: { ...BASE_FIGURES, confidence: cite(listCitedFields(BASE_FIGURES)) },
};

const componentWith = (changes: Fields) => ({ ...BASE_COMPONENT, ...changes });

const withBaseline = (changes: Fields) => {
  const figures = { ...BASE_FIGURES, ...changes };
  return componentWith({
    baseline: { ...figures, confidence: cite(listCitedFields(figures)) },
  });
};

const withConfidence = (confidence: Fields, changes: Fields = {}) =>
  componentWith({ baseline: { ...BASE_FIGURES, ...changes, confidence } });

const withoutTierFor = (uncitedField: string, changes: Fields = {}) => {
  const figures = { ...BASE_FIGURES, ...changes };
  const otherFields = listCitedFields(figures).filter((field) => field !== uncitedField);
  return withConfidence(cite(otherFields), changes);
};

const withReplicaTier = (entry: Fields) =>
  withConfidence({ ...BASE_COMPONENT.baseline.confidence, replicaCapacityRps: entry });

const withPort = (port: Fields) => componentWith({ ports: { in: [port] } });

const withParam = (param: Fields) => componentWith({ params: [param] });

const numberParam = (changes: Fields) => ({
  key: "setting",
  label: "Setting",
  kind: "number",
  min: 0,
  max: 1,
  default: 0.5,
  affects: ["errorRate"],
  unit: "share",
  ...changes,
});

const enumParam = (option: Fields) => ({
  key: "policy",
  label: "Policy",
  kind: "enum",
  scope: "node",
  options: [option],
  default: "lru",
});

const snapshotWithout = (field: string) => ({ node: componentWith({ [field]: undefined }) });

const missingTierIssue = (field: string): ExpectedIssue => ({
  path: ["baseline", "confidence", field],
  message: `baseline.${field} states a number but cites no confidence tier`,
});

const unsetFieldTierIssue = (field: string): ExpectedIssue => ({
  path: ["baseline", "confidence", field],
  message: `cites a confidence tier for baseline.${field}, which this component does not set`,
});

const listIssues = (schema: z.ZodType, input: unknown) => {
  const result = schema.safeParse(input);
  return result.success ? [] : result.error.issues.map(({ path, message }) => ({ path, message }));
};

const expectIssues = ({ input, schema = ComponentDefinition, issues }: Row) => {
  expect(listIssues(schema, input)).toEqual(
    issues.map(({ path, message }) => ({ path, message: expect.stringContaining(message) })),
  );
};

const SCHEMA_ROWS: Row[] = [
  { name: "accepts the base component", input: BASE_COMPONENT, issues: [] },
  {
    name: "accepts search terms that neither the name nor a product holds",
    input: componentWith({ products: ["PostgreSQL"], searchTerms: ["pg", "database"] }),
    issues: [],
  },
  {
    name: "refuses a search term that repeats the name or a product",
    input: componentWith({ products: ["PostgreSQL"], searchTerms: ["postgresql", "Test store"] }),
    issues: [
      {
        path: ["searchTerms", 0],
        message:
          'search term "postgresql" repeats the name or a product, which the palette already matches',
      },
      {
        path: ["searchTerms", 1],
        message:
          'search term "Test store" repeats the name or a product, which the palette already matches',
      },
    ],
  },
  {
    name: "accepts a concurrency equal to what Little's Law needs for reads",
    input: withBaseline({ concurrency: 10 }),
    issues: [],
  },
  {
    name: "accepts a write p99 equal to its median, and a concurrency equal to the write need",
    input: withBaseline({ concurrency: 10, writeServiceTimeMs: { p50: 20, p99: 20 } }),
    issues: [],
  },
  {
    name: "accepts as many parallel servers as there are requests in flight at capacity",
    input: withBaseline({ parallelServers: 10 }),
    issues: [],
  },
  {
    name: "makes no Little's Law check on a median of zero",
    input: withBaseline({ serviceTimeMs: { p50: 0, p99: 100 }, concurrency: 1 }),
    issues: [],
  },
  {
    name: "makes no write check against a read median of zero, even with negative concurrency",
    input: withBaseline({
      serviceTimeMs: { p50: 0, p99: 10 },
      writeServiceTimeMs: { p50: 10, p99: 10 },
      concurrency: -1,
    }),
    issues: [
      {
        path: ["baseline", "concurrency"],
        message: 'is -1, outside the [0, Infinity] "concurrency"',
      },
    ],
  },
  {
    name: "makes no Little's Law check on a write median of zero",
    input: withBaseline({ writeServiceTimeMs: { p50: 0, p99: 5 } }),
    issues: [],
  },
  {
    name: "accepts each domain at its lower limit",
    input: withBaseline({
      queueCapacity: 0,
      baseErrorRate: 0,
      hitRate: 0,
      sharding: { shards: 1, keySkew: 0 },
    }),
    issues: [],
  },
  {
    name: "accepts each share at its upper limit",
    input: withBaseline({ baseErrorRate: 1, hitRate: 1, sharding: { shards: 2, keySkew: 1 } }),
    issues: [],
  },
  {
    name: "accepts a param whose range is exactly the domain of its field",
    input: withParam(numberParam({})),
    issues: [],
  },
  {
    name: "accepts any default on a param whose field the baseline does not state",
    input: withParam(
      numberParam({ affects: ["queueCapacity"], unit: "requests", max: 100, default: 5 }),
    ),
    issues: [],
  },
  {
    name: "accepts a url with the day it was read",
    input: withReplicaTier({
      tier: "benchmarked",
      url: "https://example.com/figures",
      readOn: "2026-01-31",
    }),
    issues: [],
  },
  {
    name: "rejects a component with no title",
    input: componentWith({ title: undefined }),
    issues: [{ path: ["title"], message: "expected string, received undefined" }],
  },
  {
    name: "rejects another schema name",
    input: componentWith({ schema: "kzkt/component@2" }),
    issues: [{ path: ["schema"], message: 'expected "kzkt/component@1"' }],
  },
  {
    name: "rejects a component with no ports",
    input: componentWith({ ports: {} }),
    issues: [{ path: ["ports"], message: "declares no ports" }],
  },
  {
    name: "rejects a port key that is not a string",
    input: withPort({ key: 1, label: "Queries" }),
    issues: [{ path: ["ports", "in", 0, "key"], message: "expected string, received number" }],
  },
  {
    name: "rejects a port with no label",
    input: withPort({ key: "queries" }),
    issues: [{ path: ["ports", "in", 0, "label"], message: "expected string, received undefined" }],
  },
  {
    name: "rejects a port that accepts an unknown archetype",
    input: withPort({ key: "queries", label: "Queries", accepts: ["server"] }),
    issues: [{ path: ["ports", "in", 0, "accepts", 0], message: "Invalid option" }],
  },
  {
    name: "rejects a required flag that is not a boolean",
    input: withPort({ key: "queries", label: "Queries", required: "yes" }),
    issues: [
      { path: ["ports", "in", 0, "required"], message: "expected boolean, received string" },
    ],
  },
  {
    name: "rejects count as the unit of a param",
    input: withParam(numberParam({ unit: "count" })),
    issues: [{ path: ["params", 0, "unit"], message: "Invalid option" }],
  },
  {
    name: "rejects an enum option with no value",
    input: withParam(enumParam({ label: "Least recently used" })),
    issues: [
      {
        path: ["params", 0, "options", 0, "value"],
        message: "expected string, received undefined",
      },
    ],
  },
  {
    name: "rejects a backtick in the help of an enum option",
    input: withParam(enumParam({ value: "lru", label: "LRU", help: "Evicts as `lru` does" })),
    issues: [{ path: ["params", 0, "options", 0, "help"], message: "is printed as written" }],
  },
  {
    name: "rejects an unknown confidence tier",
    input: withReplicaTier({ tier: "guess" }),
    issues: [
      {
        path: ["baseline", "confidence", "replicaCapacityRps", "tier"],
        message: "Invalid option",
      },
    ],
  },
  {
    name: "rejects text before the read day",
    input: withReplicaTier({ tier: "estimate", readOn: "on 2026-01-31" }),
    issues: [
      {
        path: ["baseline", "confidence", "replicaCapacityRps", "readOn"],
        message: "readOn is a calendar day, as YYYY-MM-DD",
      },
    ],
  },
  {
    name: "rejects text after the read day",
    input: withReplicaTier({ tier: "estimate", readOn: "2026-01-31T12:00" }),
    issues: [
      {
        path: ["baseline", "confidence", "replicaCapacityRps", "readOn"],
        message: "readOn is a calendar day, as YYYY-MM-DD",
      },
    ],
  },
  {
    name: "rejects a url with no read day",
    input: withReplicaTier({ tier: "benchmarked", url: "https://example.com/figures" }),
    issues: [
      {
        path: ["baseline", "confidence", "replicaCapacityRps", "readOn"],
        message: "cites a url for baseline.replicaCapacityRps without the day it was read",
      },
    ],
  },
  {
    name: "rejects a capacity that is not a number",
    input: withBaseline({ replicaCapacityRps: "fast" }),
    issues: [
      { path: ["baseline", "replicaCapacityRps"], message: "expected number, received string" },
    ],
  },
  {
    name: "rejects a service time with no p99",
    input: withBaseline({ serviceTimeMs: { p50: 10 } }),
    issues: [
      {
        path: ["baseline", "serviceTimeMs", "p99"],
        message: "expected number, received undefined",
      },
    ],
  },
  {
    name: "rejects a write service time with no p99",
    input: withBaseline({ writeServiceTimeMs: { p50: 10 } }),
    issues: [
      {
        path: ["baseline", "writeServiceTimeMs", "p99"],
        message: "expected number, received undefined",
      },
    ],
  },
  {
    name: "rejects sharding with no shard count",
    input: withBaseline({ sharding: { keySkew: 0.5 } }),
    issues: [
      {
        path: ["baseline", "sharding", "shards"],
        message: "expected number, received undefined",
      },
    ],
  },
  {
    name: "rejects a tier for a field the baseline does not have",
    input: withConfidence({ ...BASE_COMPONENT.baseline.confidence, ...cite(["hitRate"]) }),
    issues: [unsetFieldTierIssue("hitRate")],
  },
  {
    name: "rejects a tier for a field stated as undefined",
    input: withConfidence(
      { ...BASE_COMPONENT.baseline.confidence, ...cite(["hitRate"]) },
      { hitRate: undefined },
    ),
    issues: [unsetFieldTierIssue("hitRate")],
  },
  {
    name: "rejects a tier for the confidence record itself",
    input: withConfidence({ ...BASE_COMPONENT.baseline.confidence, ...cite(["confidence"]) }),
    issues: [unsetFieldTierIssue("confidence")],
  },
  {
    name: "rejects a read tail below its median",
    input: withBaseline({ serviceTimeMs: { p50: 10, p99: 9 } }),
    issues: [
      {
        path: ["baseline", "serviceTimeMs", "p99"],
        message: "p99 is 9ms and p50 is 10ms",
      },
    ],
  },
  {
    name: "rejects a write tail below its median",
    input: withBaseline({ writeServiceTimeMs: { p50: 10, p99: 9 } }),
    issues: [
      {
        path: ["baseline", "writeServiceTimeMs", "p99"],
        message: "write p99 is 9ms and write p50 is 10ms",
      },
    ],
  },
  {
    name: "rejects a concurrency below what Little's Law needs for reads",
    input: withBaseline({ concurrency: 9 }),
    issues: [{ path: ["baseline", "concurrency"], message: "9 slots cannot sustain 1000 rps" }],
  },
  {
    name: "rejects a concurrency that holds the reads but not the writes",
    input: withBaseline({ concurrency: 20, writeServiceTimeMs: { p50: 10, p99: 1000 } }),
    issues: [
      {
        path: ["baseline", "concurrency"],
        message: "20 slots cannot sustain 1000 writes per second",
      },
    ],
  },
  {
    name: "rejects more parallel servers than there are requests in flight at capacity",
    input: withBaseline({ parallelServers: 11 }),
    issues: [
      {
        path: ["baseline", "parallelServers"],
        message: "11 parallel servers cannot all be busy at 1000 rps",
      },
    ],
  },
  {
    name: "rejects a param default that differs from the baseline figure",
    input: withParam(
      numberParam({
        affects: ["replicaCapacityRps"],
        unit: "rps",
        max: 10000,
        default: 500,
      }),
    ),
    issues: [
      {
        path: ["params", 0, "default"],
        message: "defaults to 500 but the capacity it affects is 1000",
      },
    ],
  },
  {
    name: "rejects a param range that starts below the domain of its field",
    input: withParam(numberParam({ min: -1 })),
    issues: [{ path: ["params", 0], message: 'ranges [-1, 1] but affects "errorRate"' }],
  },
  {
    name: "rejects a param range that ends above the domain of its field",
    input: withParam(numberParam({ max: 2 })),
    issues: [{ path: ["params", 0], message: 'ranges [0, 2] but affects "errorRate"' }],
  },
  {
    name: "rejects a snapshot entry with no id",
    schema: RegistrySnapshot,
    input: snapshotWithout("id"),
    issues: [{ path: ["node", "id"], message: "expected string, received undefined" }],
  },
  {
    name: "rejects a snapshot entry with no title",
    schema: RegistrySnapshot,
    input: snapshotWithout("title"),
    issues: [{ path: ["node", "title"], message: "expected string, received undefined" }],
  },
  {
    name: "rejects a snapshot entry with no archetype",
    schema: RegistrySnapshot,
    input: snapshotWithout("archetype"),
    issues: [{ path: ["node", "archetype"], message: "Invalid option" }],
  },
  {
    name: "rejects a snapshot entry with no baseline",
    schema: RegistrySnapshot,
    input: snapshotWithout("baseline"),
    issues: [{ path: ["node", "baseline"], message: "expected object, received undefined" }],
  },
  {
    name: "rejects a snapshot entry with no params",
    schema: RegistrySnapshot,
    input: snapshotWithout("params"),
    issues: [{ path: ["node", "params"], message: "expected array, received undefined" }],
  },
];

const BASELINE_FIELD_ROWS: Row[] = [
  {
    name: "the domain of replicaCapacityRps",
    input: withBaseline({ replicaCapacityRps: -1 }),
    issues: [
      {
        path: ["baseline", "replicaCapacityRps"],
        message: 'is -1, outside the [0, Infinity] "replicaCapacityRps"',
      },
    ],
  },
  {
    name: "the domain of serviceTimeP50Ms",
    input: withBaseline({ serviceTimeMs: { p50: -1, p99: 10 } }),
    issues: [
      {
        path: ["baseline", "serviceTimeMs", "p50"],
        message: 'is -1, outside the [0, Infinity] "serviceTimeP50Ms"',
      },
    ],
  },
  {
    name: "the domain of serviceTimeP99Ms, which a stated p50 reads too",
    input: withBaseline({ serviceTimeMs: { p50: -5, p99: -1 } }),
    issues: [
      {
        path: ["baseline", "serviceTimeMs", "p50"],
        message: 'is -5, outside the [0, Infinity] "serviceTimeP50Ms"',
      },
      {
        path: ["baseline", "serviceTimeMs", "p99"],
        message: 'is -1, outside the [0, Infinity] "serviceTimeP50Ms"',
      },
      {
        path: ["baseline", "serviceTimeMs", "p99"],
        message: 'is -1, outside the [0, Infinity] "serviceTimeP99Ms"',
      },
    ],
  },
  {
    name: "the domain of concurrency",
    input: withBaseline({ concurrency: -1 }),
    issues: [
      { path: ["baseline", "concurrency"], message: "-1 slots cannot sustain 1000 rps" },
      {
        path: ["baseline", "concurrency"],
        message: 'is -1, outside the [0, Infinity] "concurrency"',
      },
    ],
  },
  {
    name: "the domain of queueCapacity",
    input: withBaseline({ queueCapacity: -1 }),
    issues: [
      {
        path: ["baseline", "queueCapacity"],
        message: 'is -1, outside the [0, Infinity] "queueCapacity"',
      },
    ],
  },
  {
    name: "the domain of errorRate",
    input: withBaseline({ baseErrorRate: 1.5 }),
    issues: [
      { path: ["baseline", "baseErrorRate"], message: 'is 1.5, outside the [0, 1] "errorRate"' },
    ],
  },
  {
    name: "the domain of hitRate",
    input: withBaseline({ hitRate: 1.5 }),
    issues: [{ path: ["baseline", "hitRate"], message: 'is 1.5, outside the [0, 1] "hitRate"' }],
  },
  {
    name: "the domain of shards",
    input: withBaseline({ sharding: { shards: 0 } }),
    issues: [
      {
        path: ["baseline", "sharding", "shards"],
        message: 'is 0, outside the [1, Infinity] "shards"',
      },
    ],
  },
  {
    name: "the domain of keySkew",
    input: withBaseline({ sharding: { shards: 2, keySkew: 1.5 } }),
    issues: [
      {
        path: ["baseline", "sharding", "keySkew"],
        message: 'is 1.5, outside the [0, 1] "keySkew"',
      },
    ],
  },
  {
    name: "the confidence tier of replicaCapacityRps",
    input: withoutTierFor("replicaCapacityRps"),
    issues: [missingTierIssue("replicaCapacityRps")],
  },
  {
    name: "the confidence tier of serviceTimeMs",
    input: withoutTierFor("serviceTimeMs"),
    issues: [missingTierIssue("serviceTimeMs")],
  },
  {
    name: "the confidence tier of writeServiceTimeMs",
    input: withoutTierFor("writeServiceTimeMs", { writeServiceTimeMs: { p50: 10, p99: 10 } }),
    issues: [missingTierIssue("writeServiceTimeMs")],
  },
  {
    name: "the confidence tier of queueCapacity",
    input: withoutTierFor("queueCapacity", { queueCapacity: 10 }),
    issues: [missingTierIssue("queueCapacity")],
  },
  {
    name: "the confidence tier of parallelServers",
    input: withoutTierFor("parallelServers", { parallelServers: 5 }),
    issues: [missingTierIssue("parallelServers")],
  },
  {
    name: "the confidence tier of hitRate",
    input: withoutTierFor("hitRate", { hitRate: 0.5 }),
    issues: [missingTierIssue("hitRate")],
  },
  {
    name: "the confidence tier of costUnits",
    input: withoutTierFor("costUnits", { costUnits: 1 }),
    issues: [missingTierIssue("costUnits")],
  },
];

describe("the component schema and its refinements", () => {
  it.each(SCHEMA_ROWS)("$name", expectIssues);
});

describe("each baseline field is read and checked", () => {
  it.each(BASELINE_FIELD_ROWS)("$name", expectIssues);
});
