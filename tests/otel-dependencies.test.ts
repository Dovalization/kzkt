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
): OtelSpan => ({
  spanId,
  serviceName,
  parentSpanId,
  attributes,
  durationMs: undefined,
  // Topology, not timing: these files never reach `observedServiceTimes`.
  kind: "server",
});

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
        componentId: "storage.sql",
      },
    ]);
    expect(result.edges).toEqual([{ from: "checkout", to: "postgresql:orders-db", fanout: 1 }]);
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
      { key: "redis", system: "redis", targetName: undefined, componentId: "cache.redis" },
    ]);
    expect(result.edges).toEqual([{ from: "checkout", to: "redis", fanout: 2 }]);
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
    expect(result.edges).toEqual([{ from: "checkout", to: "postgresql:orders-db", fanout: 2 }]);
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
