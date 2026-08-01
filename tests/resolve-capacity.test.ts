import { describe, expect, it } from "vitest";

import { resolveCapacity } from "@/engine/solver/resolve-capacity";

import type { ComponentDef, NodeInstance, ParamSpec, SolverField } from "@/engine/schema";

const numberParam = (key: string, affects: SolverField[]): ParamSpec => ({
  key,
  label: key,
  kind: "number",
  min: 0,
  max: 1_000_000,
  default: 0,
  affects,
});

/** One number param per `SolverField`, so every mapping in the table is exercised. */
const allFields: ComponentDef = {
  schema: "sdc/component@1",
  id: "test.all-fields",
  name: "All Fields",
  archetype: "service",
  category: "Test",
  summary: "A fixture exercising every SolverField mapping.",
  ports: { in: [{ key: "in", label: "In" }] },
  params: [
    numberParam("rpsPerReplica", ["rpsPerReplica"]),
    numberParam("concurrency", ["concurrency"]),
    numberParam("queueDepth", ["queueDepth"]),
    numberParam("hitRate", ["hitRate"]),
    numberParam("errorRate", ["errorRate"]),
    numberParam("serviceTimeMs", ["serviceTimeMs"]),
    numberParam("shardCount", ["shardCount"]),
    numberParam("keySkew", ["keySkew"]),
  ],
  capacity: {
    rpsPerReplica: 1000,
    serviceTimeMs: { p50: 12, p99: 45 },
    concurrency: 128,
    queueDepth: 512,
    hitRate: 0.5,
    baseErrorRate: 0.001,
    sharding: { shardCount: 4, strategy: "hash", keySkew: 0 },
  },
};

/** Same shape, no `sharding` block — the case a shard param should no-op against. */
const unsharded: ComponentDef = {
  ...allFields,
  id: "test.unsharded",
  capacity: {
    rpsPerReplica: 1000,
    concurrency: 128,
  },
};

const nodeWith = (component: string, params?: NodeInstance["params"]): NodeInstance => ({
  id: "n1",
  component,
  replicas: 1,
  ...(params ? { params } : {}),
});

describe("resolveCapacity", () => {
  it("returns the registry capacity unchanged when params is absent", () => {
    const resolved = resolveCapacity(nodeWith("test.all-fields"), allFields);
    expect(resolved).toEqual(allFields.capacity);
  });

  it("returns the registry capacity unchanged when params is empty", () => {
    const resolved = resolveCapacity(nodeWith("test.all-fields", {}), allFields);
    expect(resolved).toEqual(allFields.capacity);
  });

  it("returns an empty capacity when the component is unresolved", () => {
    expect(resolveCapacity(nodeWith("nothing.here"), undefined)).toEqual({});
  });

  it("overrides shardCount, leaving keySkew and strategy at their registry defaults", () => {
    const resolved = resolveCapacity(nodeWith("test.all-fields", { shardCount: 16 }), allFields);
    expect(resolved.sharding).toEqual({ shardCount: 16, strategy: "hash", keySkew: 0 });
  });

  it("overrides keySkew, leaving shardCount and strategy at their registry defaults", () => {
    const resolved = resolveCapacity(nodeWith("test.all-fields", { keySkew: 0.7 }), allFields);
    expect(resolved.sharding).toEqual({ shardCount: 4, strategy: "hash", keySkew: 0.7 });
  });

  it("scales p99 by the same ratio the param moves p50, rather than writing p50 alone", () => {
    const resolved = resolveCapacity(nodeWith("test.all-fields", { serviceTimeMs: 24 }), allFields);
    // 24 / 12 = 2×, so p99 goes from 45 to 90 — the ratio the registry
    // shipped is preserved, not just the raw override value stored.
    expect(resolved.serviceTimeMs).toEqual({ p50: 24, p99: 90 });
  });

  it("maps errorRate onto baseErrorRate, never a bare errorRate key", () => {
    const resolved = resolveCapacity(nodeWith("test.all-fields", { errorRate: 0.05 }), allFields);
    expect(resolved.baseErrorRate).toBe(0.05);
    expect(resolved).not.toHaveProperty("errorRate");
  });

  type DirectField = "rpsPerReplica" | "concurrency" | "queueDepth" | "hitRate";

  it.each<[DirectField, number]>([
    ["rpsPerReplica", 5000],
    ["concurrency", 256],
    ["queueDepth", 1024],
    ["hitRate", 0.9],
  ])("maps %s directly onto the same-named capacity field", (field, value) => {
    const resolved = resolveCapacity(nodeWith("test.all-fields", { [field]: value }), allFields);
    expect(resolved[field]).toBe(value);
  });

  it("treats a type-mismatched param value as absent rather than throwing", () => {
    const malformed = nodeWith("test.all-fields", {
      // A stale scene predating a param's kind change, or a hand-edited share
      // link — `resolveCapacity` must not throw on it (invariant 6).
      rpsPerReplica: "not-a-number" as unknown as number,
    });

    expect(() => resolveCapacity(malformed, allFields)).not.toThrow();
    expect(resolveCapacity(malformed, allFields).rpsPerReplica).toBe(1000);
  });

  it("ignores a shardCount override when the component declares no sharding block", () => {
    const resolved = resolveCapacity(nodeWith("test.unsharded", { shardCount: 8 }), unsharded);
    expect(resolved.sharding).toBeUndefined();
  });

  it("ignores a keySkew override when the component declares no sharding block", () => {
    const resolved = resolveCapacity(nodeWith("test.unsharded", { keySkew: 0.5 }), unsharded);
    expect(resolved.sharding).toBeUndefined();
  });
});
