import { inferDependencies } from "kzkt/design/otel-import/dependencies";
import { describe, expect, it } from "vitest";

import type { OtelSpan } from "kzkt/design/otel-import/trace";

/**
 * Dependency inference, Phase 10 step 3. A datastore or a broker usually has
 * no span of its own, so the property under test is that a CLIENT span's own
 * attributes are enough to place a node for it, group it correctly against
 * another instance of the same kind, and report what this pipeline can't
 * place rather than inventing an eighth archetype for it.
 */

const span = (
  spanId: string,
  serviceName: string,
  parentSpanId?: string,
  attributes: Record<string, string> = {},
  kind: OtelSpan["kind"] = "server",
): OtelSpan => ({
  spanId,
  serviceName,
  parentSpanId,
  attributes,
  durationMs: undefined,
  // Topology, not timing: these files never reach `buildMeasuredServiceTimes`.
  kind,
  name: "",
  isStream: false,
  startUnixMs: undefined,
});

const ORDERS = { "messaging.system": "kafka", "messaging.destination.name": "orders" };

describe("inferDependencies", () => {
  it("places a node for a recognized db.system call", () => {
    const spans = [
      span("root", "checkout"),
      span("query", "checkout", "root", {
        "db.system": "postgresql",
        "server.address": "orders-db",
      }),
    ];

    const result = inferDependencies(spans);
    expect(result.dependencies).toEqual([
      {
        key: "postgresql:orders-db",
        system: "postgresql",
        targetName: "orders-db",
        componentId: "sql-store",
      },
    ]);
    expect(result.edges).toEqual([
      { from: "checkout", to: "postgresql:orders-db", fanout: 1, mode: "sync" },
    ]);
    expect(result.skipped).toEqual([]);
  });

  it("keeps two instances of the same system apart by target name", () => {
    const spans = [
      span("root", "checkout"),
      span("q1", "checkout", "root", { "db.system": "postgresql", "server.address": "orders-db" }),
      span("q2", "checkout", "root", {
        "db.system": "postgresql",
        "server.address": "inventory-db",
      }),
    ];

    const result = inferDependencies(spans);
    expect(result.dependencies.map((dependency) => dependency.key).sort()).toEqual([
      "postgresql:inventory-db",
      "postgresql:orders-db",
    ]);
  });

  it("groups two instances with no target name into one node keyed on system alone", () => {
    const spans = [
      span("root", "checkout"),
      span("q1", "checkout", "root", { "db.system": "redis" }),
      span("q2", "checkout", "root", { "db.system": "redis" }),
    ];

    const result = inferDependencies(spans);
    expect(result.dependencies).toEqual([
      { key: "redis", system: "redis", targetName: undefined, componentId: "cache" },
    ]);
    expect(result.edges).toEqual([{ from: "checkout", to: "redis", fanout: 2, mode: "sync" }]);
  });

  it("computes fanout the same way inferEdges does — calls per invocation of the caller", () => {
    // Five requests to checkout, each making two calls to the same Postgres.
    const spans = Array.from({ length: 5 }, (_, index) => [
      span(`root-${String(index)}`, "checkout"),
      span(`q1-${String(index)}`, "checkout", `root-${String(index)}`, {
        "db.system": "postgresql",
        "server.address": "orders-db",
      }),
      span(`q2-${String(index)}`, "checkout", `root-${String(index)}`, {
        "db.system": "postgresql",
        "server.address": "orders-db",
      }),
    ]).flat();

    const result = inferDependencies(spans);
    expect(result.edges).toEqual([
      { from: "checkout", to: "postgresql:orders-db", fanout: 2, mode: "sync" },
    ]);
  });

  it("does not divide by a call that the service starts with no request above it", () => {
    const REDIS = { "db.system": "redis", "server.address": "valkey-cart" };
    const spans = [
      span("serve-1", "cart"),
      span("serve-2", "cart"),
      span("get-1", "cart", "serve-1", REDIS, "client"),
      span("get-2", "cart", "serve-2", REDIS, "client"),
      span("own-call", "cart", undefined, {}, "client"),
    ];

    expect(inferDependencies(spans).edges).toEqual([
      { from: "cart", to: "redis:valkey-cart", mode: "sync", fanout: 1 },
    ]);
  });

  it("reports an unrecognized system rather than placing a node for it", () => {
    const spans = [
      span("root", "checkout"),
      span("query", "checkout", "root", { "db.system": "some-future-database" }),
    ];

    const result = inferDependencies(spans);
    expect(result.dependencies).toEqual([]);
    expect(result.edges).toEqual([]);
    expect(result.skipped).toEqual(["some-future-database"]);
  });

  it("names an unrecognized system once even when several spans claim it", () => {
    const spans = [
      span("root", "checkout"),
      span("a", "checkout", "root", { "db.system": "some-future-database" }),
      span("b", "checkout", "root", { "db.system": "some-future-database" }),
    ];

    expect(inferDependencies(spans).skipped).toEqual(["some-future-database"]);
  });

  it("ignores a plain service-to-service span entirely", () => {
    const spans = [span("root", "checkout"), span("child", "inventory", "root")];

    const result = inferDependencies(spans);
    expect(result.dependencies).toEqual([]);
    expect(result.edges).toEqual([]);
    expect(result.skipped).toEqual([]);
  });

  it("never throws on an empty span list", () => {
    expect(() => inferDependencies([])).not.toThrow();
    expect(inferDependencies([])).toEqual({ dependencies: [], edges: [], skipped: [] });
  });
});

describe("inferDependencies gives a message its direction (A57)", () => {
  it("makes an asynchronous edge from the service to the destination, for a producer span", () => {
    const spans = [
      span("root", "checkout"),
      span("publish", "checkout", "root", ORDERS, "producer"),
    ];

    expect(inferDependencies(spans).edges).toEqual([
      { from: "checkout", to: "kafka:orders", mode: "async", fanout: 1 },
    ]);
  });

  it("makes an asynchronous edge from the destination to the service, for a consumer span", () => {
    const spans = [
      span("root", "accounting", undefined, {}, "internal"),
      span("receive", "accounting", "root", ORDERS, "consumer"),
    ];

    expect(inferDependencies(spans).edges).toEqual([
      { from: "kafka:orders", to: "accounting", mode: "async" },
    ]);
  });

  it.each([
    ["messaging.operation.type", "receive", "consume"],
    ["messaging.operation.type", "process", "consume"],
    ["messaging.operation.type", "settle", "consume"],
    ["messaging.operation", "receive", "consume"],
    ["messaging.operation", "deliver", "consume"],
    ["messaging.operation.type", "send", "publish"],
    ["messaging.operation.type", "create", "publish"],
    ["messaging.operation", "publish", "publish"],
  ])("reads %s %s as %s when the kind of the span does not say", (attribute, operation, way) => {
    const spans = [
      span("root", "billing"),
      span("message", "billing", "root", { ...ORDERS, [attribute]: operation }, "client"),
    ];
    const [edge] = inferDependencies(spans).edges;

    expect(edge?.mode).toBe("async");
    expect(edge?.from).toBe(way === "publish" ? "billing" : "kafka:orders");
    expect(edge?.to).toBe(way === "publish" ? "kafka:orders" : "billing");
    expect(edge).not.toHaveProperty("isDirectionAssumed");
  });

  it("lets the kind of the span win over the operation", () => {
    const spans = [
      span("root", "billing"),
      span(
        "message",
        "billing",
        "root",
        { ...ORDERS, "messaging.operation": "receive" },
        "producer",
      ),
    ];

    expect(inferDependencies(spans).edges[0]?.from).toBe("billing");
  });

  it("points the service at the destination and marks the direction, when no span says", () => {
    const spans = [span("root", "billing"), span("message", "billing", "root", ORDERS, "client")];

    expect(inferDependencies(spans).edges).toEqual([
      {
        from: "billing",
        to: "kafka:orders",
        mode: "async",
        fanout: 1,
        isDirectionAssumed: true,
      },
    ]);
  });

  it("makes one edge for a consumer that emits a receive span and a process span", () => {
    const spans = [
      span("receive", "accounting", undefined, ORDERS, "consumer"),
      span("process", "accounting", "receive", ORDERS, "consumer"),
    ];

    expect(inferDependencies(spans).edges).toEqual([
      { from: "kafka:orders", to: "accounting", mode: "async" },
    ]);
  });

  describe("with the host of the broker beside the destination", () => {
    const at = (system: string, destination?: string) => ({
      "messaging.system": system,
      "server.address": "broker.prod.internal",
      ...(destination !== undefined && { "messaging.destination.name": destination }),
    });
    const listEdges = (spans: OtelSpan[]) =>
      inferDependencies(spans).edges.map(({ from, to }) => `${from} → ${to}`);

    it("keeps two topics of one broker apart", () => {
      const spans = [
        span("a", "orders", undefined, at("kafka", "orders"), "producer"),
        span("b", "billing", "a", at("kafka", "orders"), "consumer"),
        span("c", "audit", undefined, at("kafka", "refunds"), "producer"),
        span("d", "mailer", "c", at("kafka", "refunds"), "consumer"),
      ];

      expect(listEdges(spans)).toEqual([
        "orders → kafka:orders",
        "kafka:orders → billing",
        "audit → kafka:refunds",
        "kafka:refunds → mailer",
      ]);
      expect(inferDependencies(spans).dependencies.map(({ targetName }) => targetName)).toEqual([
        "orders",
        "refunds",
      ]);
    });

    it("names the broker where a span gives no destination", () => {
      const spans = [span("a", "orders", undefined, at("kafka"), "producer")];
      expect(listEdges(spans)).toEqual(["orders → kafka:broker.prod.internal"]);
    });

    it("keeps the way through RabbitMQ, where the two sides name it differently", () => {
      const spans = [
        span("a", "orders", undefined, at("rabbitmq", "shop:paid"), "producer"),
        span("b", "billing", "a", at("rabbitmq", "shop:paid:billing"), "consumer"),
      ];
      expect(listEdges(spans)).toEqual([
        "orders → rabbitmq:broker.prod.internal",
        "rabbitmq:broker.prod.internal → billing",
      ]);
    });
  });

  it("makes two edges for a service that publishes to a destination and consumes from it", () => {
    const spans = [
      span("root", "relay"),
      span("in", "relay", "root", ORDERS, "consumer"),
      span("out", "relay", "root", ORDERS, "producer"),
    ];

    expect(inferDependencies(spans).edges).toEqual(
      expect.arrayContaining([
        { from: "kafka:orders", to: "relay", mode: "async" },
        { from: "relay", to: "kafka:orders", mode: "async", fanout: 1 },
      ]),
    );
    expect(inferDependencies(spans).edges).toHaveLength(2);
  });

  it("keeps a call to a database synchronous", () => {
    const spans = [
      span("root", "checkout"),
      span("query", "checkout", "root", { "db.system": "postgresql" }, "client"),
    ];

    expect(inferDependencies(spans).edges[0]?.mode).toBe("sync");
  });
});
