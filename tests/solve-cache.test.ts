import { describe, expect, it } from "vitest";

import { loadComponentRegistry } from "@/registry/loader";
import { createSolveCache } from "@/simulation/cache";
import { createDefaultWorkload } from "@/simulation/workload";

import type { Design } from "@/design/design";
import type { SolveInput } from "@/simulation/output";

const REGISTRY = loadComponentRegistry();

const CHAIN: Design = {
  schema: "sdc/design@1",
  id: "design-1",
  title: "Chain",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    { id: "api", component: "compute.app_server", replicas: 6 },
  ],
  edges: [
    { id: "client-api", from: { node: "client" }, to: { node: "api" }, mode: "sync", fanout: 1 },
  ],
};

const at = (trafficFactor: number, design: Design = CHAIN): SolveInput => ({
  design,
  workload: createDefaultWorkload("client"),
  registryVersion: "test",
  trafficFactor,
});

const scaled = (replicas: number): Design => ({
  ...CHAIN,
  nodes: CHAIN.nodes.map((node) => (node.id === "api" ? { ...node, replicas } : node)),
});

describe("createSolveCache", () => {
  it("answers the same input from the cache the second time", () => {
    const cache = createSolveCache(REGISTRY);

    const first = cache.solve(at(1));
    const second = cache.solve(at(1));

    // Identity, not equality: a fresh solve would be a different object with
    // the same numbers, and that is exactly what this is here to avoid.
    expect(second).toBe(first);
    expect(cache.stats()).toMatchObject({ hits: 1, misses: 1 });
  });

  it("treats a different traffic factor as a different question", () => {
    // The reason `solveKey` includes it, and the reason this cache does nothing
    // for a slider drag: every frame is a new key.
    const cache = createSolveCache(REGISTRY);

    cache.solve(at(1));
    cache.solve(at(2));

    expect(cache.stats()).toMatchObject({ hits: 0, misses: 2 });
  });

  it("treats a changed design as a different question", () => {
    const cache = createSolveCache(REGISTRY);

    cache.solve(at(1));
    cache.solve(at(1, scaled(9)));

    expect(cache.stats()).toMatchObject({ hits: 0, misses: 2 });
  });

  it("serves an unchanged past after the present moves — the case it exists for", () => {
    // The edit path: the design changes, and every point behind it does not.
    const cache = createSolveCache(REGISTRY);
    const history = [scaled(2), scaled(4), scaled(6)];

    history.forEach((design) => cache.solve(at(1, design)));
    cache.solve(at(1, scaled(8)));
    history.forEach((design) => cache.solve(at(1, design)));

    expect(cache.stats()).toMatchObject({ hits: 3, misses: 4 });
  });

  it("evicts the least recently used, not the first computed", () => {
    const cache = createSolveCache(REGISTRY, { capacity: 2 });

    const first = cache.solve(at(1, scaled(1)));
    cache.solve(at(1, scaled(2)));
    // Touching the first makes the SECOND the stale one.
    cache.solve(at(1, scaled(1)));
    cache.solve(at(1, scaled(3)));

    expect(cache.stats().size).toBe(2);
    expect(cache.solve(at(1, scaled(1)))).toBe(first);
  });

  it("stays at its capacity however long the session runs", () => {
    const cache = createSolveCache(REGISTRY, { capacity: 4 });

    Array.from({ length: 40 }, (_, index) => index).forEach((index) => {
      cache.solve(at(1, scaled(index + 1)));
    });

    expect(cache.stats().size).toBe(4);
  });

  it("returns what an uncached solve would have", () => {
    // The property that makes the whole thing safe to have: purity means a hit
    // and a miss are the same answer, so nothing downstream can tell.
    const uncached = createSolveCache(REGISTRY, { capacity: 0 });
    const cached = createSolveCache(REGISTRY);

    cached.solve(at(4));

    expect(cached.solve(at(4))).toEqual(uncached.solve(at(4)));
  });
});
