import { describe, expect, it } from "vitest";

import {
  findMatchedProduct,
  findMatchingComponents,
  getMatchScore,
} from "@/components/canvas/palette-search";
import { components } from "@/components/canvas/registry";

import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * What each search finds, in order, as the palette shows each row: the name, and after "·" the
 * product that the search found it by. A whole word of a name comes first, then an equal term or
 * product, then a whole word of a term or a product, then the start of a word. Loose letters and
 * the middle of a word find nothing.
 */
const FOUND_BY_SEARCH: [search: string, rows: string[]][] = [
  ["redis", ["Cache · Redis", "Key-value store · Redis"]],
  ["postgres", ["SQL store · PostgreSQL"]],
  ["kafka", ["Event stream · Kafka", "Worker · Kafka consumer"]],
  ["nginx", ["Load balancer · NGINX"]],
  ["s3", ["Object store · S3", "Cold storage · S3 Glacier"]],
  ["database", ["SQL store", "NoSQL store", "Key-value store", "Vector store"]],
  ["queue", ["Message queue"]],
  ["lambda", ["Worker", "App server"]],
  ["websocket", ["Realtime server · WebSocket server"]],
  ["cache", ["Cache", "CDN"]],
  ["rabbitmq", ["Message queue · RabbitMQ"]],
  ["dynamodb", ["NoSQL store · DynamoDB"]],
  ["elasticsearch", ["Search index · Elasticsearch"]],
  ["cloudflare", ["CDN · Cloudflare", "Object store · Cloudflare R2"]],
  ["kv", ["Key-value store"]],
  ["sql", ["SQL store"]],
  ["search", ["Search index"]],
  ["cron", ["Worker"]],
  ["user", ["Client"]],
  ["pg", ["SQL store · PostgreSQL"]],
  ["ddb", ["NoSQL store · DynamoDB"]],
  ["vm", ["App server"]],
  ["es", ["Search index · Elasticsearch"]],
  ["lb", ["Load balancer"]],
  ["mq", ["Message queue"]],
  ["sqs", ["Message queue · Amazon SQS"]],
  ["sns", ["Pub/Sub topic · Amazon SNS"]],
  ["mongo", ["NoSQL store · MongoDB"]],
  ["gw", ["API gateway"]],
  ["ws", ["Realtime server · WebSocket server"]],
  ["k8s", ["App server"]],
  ["rmq", ["Message queue · RabbitMQ"]],
  ["gcs", ["Object store · Google Cloud Storage"]],
  ["alb", ["Load balancer"]],
  ["elb", ["Load balancer · Elastic Load Balancing"]],
  ["fn", ["Worker", "App server"]],
  ["fts", ["Search index"]],
  ["browser", ["Client"]],
  ["mobile", ["Client"]],
  ["bucket", ["Object store"]],
  ["db", ["SQL store", "NoSQL store · Cosmos DB", "Key-value store", "Vector store"]],
  ["api", ["API gateway", "Third-party API", "App server"]],
  ["proxy", ["Load balancer", "Service mesh sidecar"]],
  ["edge", ["CDN", "API gateway", "Load balancer", "Service mesh sidecar"]],
  ["event", ["Event stream", "Pub/Sub topic · EventBridge"]],
  ["load bal", ["Load balancer"]],
  ["redis cache", ["Cache · Redis"]],
  [
    "storage",
    [
      "Cold storage",
      "Cache",
      "Key-value store",
      "NoSQL store",
      "Object store",
      "Search index",
      "SQL store",
      "Vector store",
    ],
  ],
  ["xyz", []],
  ["qq", []],
  ["tabase", []],
];

const all = [...components.values()];

const findRows = (search: string): string[] =>
  findMatchingComponents(all, search).map((component) => {
    const product = findMatchedProduct(component, search);
    return product === undefined ? component.title : `${component.title} · ${product}`;
  });

describe("the palette's search", () => {
  it.each(FOUND_BY_SEARCH)("finds, for %j, these rows in this order", (search, rows) => {
    expect(findRows(search)).toEqual(rows);
  });

  it("finds the same rows whatever the case and the spaces", () => {
    expect(findRows("  Load   BAL ")).toEqual(findRows("load bal"));
  });

  it("lists every component for an empty search", () => {
    expect(findMatchingComponents(all, "")).toHaveLength(all.length);
  });
});

const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "");

/** Read from the registry, so a product that a contributor adds is checked without a new test. */
const productQueries = [
  ...new Set(
    all.flatMap((component) =>
      (component.products ?? []).flatMap((product) => [product.toLowerCase(), ...wordsOf(product)]),
    ),
  ),
].sort();

const holdsQuery = (component: ComponentDefinition, query: string): boolean =>
  [component.title, ...(component.products ?? []), ...(component.searchTerms ?? [])].some(
    (text) => text.toLowerCase() === query || wordsOf(text).includes(query),
  );

const findTopRanked = (query: string): ComponentDefinition[] => {
  const scored = all.map((component) => ({ component, score: getMatchScore(component, query) }));
  const topScore = Math.max(...scored.map((row) => row.score));
  return scored.filter((row) => row.score === topScore).map((row) => row.component);
};

describe("the palette's search by a product", () => {
  it("reads products from the registry", () => {
    expect(productQueries.length).toBeGreaterThan(100);
  });

  it.each(productQueries)("lists only components that hold %j at the top", (query) => {
    const top = findTopRanked(query);

    expect(top.length).toBeGreaterThan(0);
    expect(top.filter((component) => !holdsQuery(component, query))).toEqual([]);
  });

  it.each([
    ["redis", ["cache", "keyvalue-store"]],
    ["envoy", ["load-balancer", "sidecar"]],
  ])("keeps the components that are both equal to %j in registry order", (query, ids) => {
    expect(findTopRanked(query).map((component) => component.id)).toEqual(ids);
  });

  it("does not find the Object store by its vendor's name", () => {
    expect(findMatchingComponents(all, "amazon").map((component) => component.id)).not.toContain(
      "object-store",
    );
  });
});

describe("the palette's search by the old words for a category", () => {
  const findIds = (query: string): string[] =>
    findMatchingComponents(all, query).map((component) => component.id);
  const listIdsOf = (category: ComponentDefinition["category"]): string[] =>
    all.filter((component) => component.category === category).map((component) => component.id);

  it.each(["traffic", "edge"])("still finds every Networking component by %j", (query) => {
    expect(findIds(query)).toEqual(expect.arrayContaining(listIdsOf("networking")));
  });

  it("still finds every Messaging component by async", () => {
    expect(findIds("async")).toEqual(expect.arrayContaining(listIdsOf("messaging")));
  });
});
