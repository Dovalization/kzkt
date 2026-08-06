import { describe, expect, it } from "vitest";

import { hashDesign } from "@/design/content-hash";
import { loadComponentRegistry } from "@/registry/loader";
import { compareSolves, withNodeDown } from "@/simulation/counterfactual";
import { solve } from "@/simulation/solver";
import { createDefaultWorkload } from "@/simulation/workload";

import type { Design, Edge } from "@/design/design";
import type { SolveInput } from "@/simulation/output";

/**
 * Asking a question by solving a design that does not exist.
 *
 * The load-bearing assertion here is not any number — it is that asking leaves
 * the design untouched. A counterfactual that mutated the design would put a
 * node kill in the undo stack and change a design's identity in order to ask
 * about it.
 */

const REGISTRY = loadComponentRegistry();

const edge = (id: string, from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
  id,
  from: { node: from },
  to: { node: to },
  mode: "sync",
  fanout: 1,
  ...rest,
});

const CHAIN: Design = {
  schema: "sdc/design@1",
  id: "design-1",
  title: "Chain",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    { id: "api", component: "compute.app_server", replicas: 6 },
    { id: "db", component: "storage.nosql", replicas: 4 },
  ],
  edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
};

const at = (trafficFactor: number, design: Design = CHAIN): SolveInput => ({
  design,
  workload: createDefaultWorkload("client"),
  registryVersion: "test",
  trafficFactor,
});

const run = (input: SolveInput) => solve(input, { components: REGISTRY });

describe("withNodeDown", () => {
  it("leaves the original design untouched", async () => {
    const before = await hashDesign(CHAIN);
    withNodeDown(CHAIN, "db");
    const after = await hashDesign(CHAIN);

    // Identity, not just equality: `contentHash` is what `Design.contentHash`
    // stores and what a diff compares, so this is the assertion that asking
    // the question cannot change which design you are looking at.
    expect(after).toBe(before);
    expect(CHAIN.nodes.find((node) => node.id === "db")?.replicas).toBe(4);
  });

  it("stops exactly one node", () => {
    const killed = withNodeDown(CHAIN, "db");

    expect(killed.nodes.find((node) => node.id === "db")?.replicas).toBe(0);
    expect(killed.nodes.find((node) => node.id === "api")?.replicas).toBe(6);
  });

  it("produces a design the solver reports as down", () => {
    // No schema support needed: `statusFor` has returned `down` for a node with
    // capacity and no replicas since Milestone 1, with nothing to drive it.
    const result = run(at(1, withNodeDown(CHAIN, "db")));

    expect(result.nodes.db?.status).toBe("down");
    expect(result.nodes.db?.servedRps).toBe(0);
  });

  it("does nothing to a client, which is a boundary condition and not a component", () => {
    // Traffic enters at `TrafficClass.source` regardless of replica count, so
    // stopping the client changes no number. The UI does not offer the question
    // here; this pins why.
    const alive = run(at(1));
    const killed = run(at(1, withNodeDown(CHAIN, "client")));

    expect(killed.system.totalRps).toBeCloseTo(alive.system.totalRps, 6);
    expect(compareSolves(alive, killed).affected).toEqual([]);
  });
});

describe("compareSolves", () => {
  it("signs the deltas so direction survives", () => {
    const alive = run(at(1));
    const killed = run(at(1, withNodeDown(CHAIN, "db")));
    const delta = compareSolves(alive, killed);

    // Losing the store cannot make anything better.
    expect(delta.errorRate).toBeGreaterThan(0);
    expect(delta.availability).toBeLessThan(0);
  });

  it("measures the blast in errors, because a dead dependency fails fast", () => {
    // The finding that reshaped this comparison. Killing the store does NOT
    // change the app server's status: a down node answers immediately, so the
    // caller is never blocked, its occupancy never rises, and `status` — driven
    // by utilisation and in-flight work — sits still at "healthy". What moves
    // is its error rate, from ~0 to ~1. Reporting status alone would have shown
    // an empty answer for the case the feature exists to explain.
    const alive = run(at(1));
    const killed = run(at(1, withNodeDown(CHAIN, "db")));
    const delta = compareSolves(alive, killed);

    const api = delta.affected.find((impact) => impact.nodeId === "api");
    expect(api?.status).toBeUndefined();
    expect(api?.errorRate).toBeGreaterThan(0.9);

    // And the store itself moves on both axes.
    const db = delta.affected.find((impact) => impact.nodeId === "db");
    expect(db?.status).toEqual({ from: "healthy", to: "down" });
  });

  it("reports nothing when nothing moved", () => {
    const alive = run(at(1));
    expect(compareSolves(alive, alive)).toEqual({
      p99Ms: 0,
      errorRate: 0,
      availability: 0,
      totalRps: 0,
      affected: [],
      appeared: [],
      disappeared: [],
    });
  });

  it("names a node that is on one side only instead of dropping it", () => {
    // The open edge this function carried: keyed off `before`, a removed node
    // fell out of a map lookup and an added one was never looked for. Harmless
    // while only the counterfactual called it — `withNodeDown` stops a node
    // rather than deleting one — and exactly what a design diff does.
    const whole = run(at(1));
    const shortened = run(
      at(1, {
        ...CHAIN,
        nodes: CHAIN.nodes.filter((node) => node.id !== "db"),
        edges: CHAIN.edges.filter((each) => each.to.node !== "db"),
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
    const killed = run(at(1, withNodeDown(CHAIN, "db")));

    expect(compareSolves(alive, killed)).toEqual(compareSolves(alive, killed));
  });
});
