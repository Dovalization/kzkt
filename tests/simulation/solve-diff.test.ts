import { buildComponentRegistry } from "kzkt/registry/loader";
import { compareSolves } from "kzkt/simulation/solve-diff";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";
import type { SolveInput } from "kzkt/simulation/output";

/**
 * What changed between two solves — generic over why there are two.
 *
 * `withNodeDown` (the counterfactual half, `blast-radius.tsx`) lives outside
 * `simulation/` now, so the fixture here just stops a node directly rather
 * than importing it; what this file fixes is `compareSolves` itself.
 */

const REGISTRY = buildComponentRegistry();

const edge = (id: string, from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...rest,
});

const CHAIN: Design = {
  title: "Chain",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 6 },
    { id: "db", componentId: "nosql-store", replicas: 4 },
  ],
  edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
};

/** Test fixture only — the real thing is a local helper in `blast-radius.tsx`. */
const stopped = (design: Design, nodeId: string): Design => ({
  ...design,
  nodes: design.nodes.map((node) => (node.id === nodeId ? { ...node, replicas: 0 } : node)),
});

const at = (trafficFactor: number, design: Design = CHAIN): SolveInput => ({
  design,
  workload: buildDefaultWorkload("client"),
  registryVersion: "test",
  trafficFactor,
});

const run = (input: SolveInput) => solve(input, { components: REGISTRY });

describe("compareSolves", () => {
  it("signs the deltas so direction survives", () => {
    const alive = run(at(1));
    const killed = run(at(1, stopped(CHAIN, "db")));
    const delta = compareSolves(alive, killed);

    // Losing the store cannot make anything better.
    expect(delta.errorRate).toBeGreaterThan(0);
    expect(delta.availability).toBeLessThan(0);
  });

  it("keeps where the whole design ends, so a reader never adds a delta to a newer solution", () => {
    const alive = run(at(1));
    const killed = run(at(1, stopped(CHAIN, "db")));
    const delta = compareSolves(alive, killed);

    expect(delta.after).toEqual({ p99Ms: killed.system.p99, errorRate: killed.system.errorRate });
    expect(delta.after.errorRate).not.toBe(alive.system.errorRate);
  });

  it("measures the blast in errors, because a dead dependency fails fast", () => {
    // The finding that reshaped this comparison. Killing the store does NOT
    // change the app server's status: a down node answers immediately, so the
    // caller is never blocked, its occupancy never rises, and `status` — driven
    // by utilisation and in-flight work — sits still at "healthy". What moves
    // is its error rate, from ~0 to ~1. Reporting status alone would have shown
    // an empty answer for the case the feature exists to explain.
    const alive = run(at(1));
    const killed = run(at(1, stopped(CHAIN, "db")));
    const delta = compareSolves(alive, killed);

    const api = delta.affected.find((impact) => impact.nodeId === "api");
    expect(api?.status).toBeUndefined();
    expect(api?.errorRate).toBeGreaterThan(0.9);
    expect(api?.after.status).toBe("healthy");
    expect(api?.after.errorRate).toBe(killed.nodes.api?.errorRate);

    // And the store itself moves on both axes.
    const db = delta.affected.find((impact) => impact.nodeId === "db");
    expect(db?.status).toEqual({ from: "healthy", to: "down" });
    expect(db?.after.status).toBe("down");
  });

  it("reports nothing when nothing moved", () => {
    const alive = run(at(1));
    expect(compareSolves(alive, alive)).toEqual({
      p99Ms: 0,
      errorRate: 0,
      availability: 0,
      totalRps: 0,
      after: { p99Ms: alive.system.p99, errorRate: alive.system.errorRate },
      affected: [],
      appeared: [],
      disappeared: [],
    });
  });

  it("names a node that is on one side only instead of dropping it", () => {
    // The open edge this function carried: keyed off `before`, a removed node
    // fell out of a map lookup and an added one was never looked for. Harmless
    // while only the counterfactual called it — stopping a node is not deleting
    // one — and exactly what a design diff does.
    const whole = run(at(1));
    const shortened = run(
      at(1, {
        ...CHAIN,
        nodes: CHAIN.nodes.filter((node) => node.id !== "db"),
        edges: CHAIN.edges.filter((each) => each.to.nodeId !== "db"),
      }),
    );

    expect(compareSolves(whole, shortened).disappeared).toEqual(["db"]);
    expect(compareSolves(shortened, whole).appeared).toEqual(["db"]);
    // And it is not also reported as a change, which would need two sides.
    expect(compareSolves(whole, shortened).affected.map((impact) => impact.nodeId)).not.toContain(
      "db",
    );
  });

  it("is a pure function of two results", () => {
    const alive = run(at(1));
    const killed = run(at(1, stopped(CHAIN, "db")));

    expect(compareSolves(alive, killed)).toEqual(compareSolves(alive, killed));
  });
});
