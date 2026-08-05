import { describe, expect, it } from "vitest";

import { canonicalDesignForm, hashDesign, shortHash } from "@/engine/content-hash";
import { createSeedDesign } from "@/engine/new-design";

import type { Design } from "@/engine/schema";

const designWith = (overrides: Partial<Design>): Design => ({
  ...createSeedDesign(() => crypto.randomUUID(), "Fixed"),
  ...overrides,
});

describe("content hash", () => {
  it("ignores layout, because moving a node is not redesigning", async () => {
    const base = designWith({ id: "design-1" });
    const nudged: Design = { ...base, layout: { "node-1": { x: 4, y: 9 } } };

    expect(await hashDesign(nudged)).toBe(await hashDesign(base));
  });

  it("changes when the topology changes", async () => {
    const base = designWith({ id: "design-1" });
    const renamed: Design = { ...base, title: "Something else" };

    expect(await hashDesign(renamed)).not.toBe(await hashDesign(base));
  });

  it("does not depend on the order properties were built in", async () => {
    const forwards = designWith({ id: "design-1", title: "A", scenarioId: "s" });
    const backwards: Design = {
      scenarioId: "s",
      edges: forwards.edges,
      nodes: forwards.nodes,
      title: "A",
      id: "design-1",
      schema: "sdc/design@1",
    };

    expect(canonicalDesignForm(backwards)).toBe(canonicalDesignForm(forwards));
  });

  it("refuses a non-finite number rather than hashing it inconsistently", () => {
    const base = designWith({ id: "design-1" });
    // Reaching past the schema on purpose: this is the case where a bad value
    // has already got in, and the hash must not paper over it.
    const withNaN: Design = {
      ...base,
      nodes: base.nodes.map((node) => ({ ...node, replicas: Number.NaN })),
    };

    expect(() => canonicalDesignForm(withNaN)).toThrow(/non-finite/);
  });

  it("is quotable at six characters", async () => {
    const hash = await hashDesign(designWith({ id: "design-1" }));
    expect(shortHash(hash)).toHaveLength(6);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("a new design", () => {
  it("is seeded with exactly one client node", () => {
    // This line asserted `client` and passed, which is how the seed design came
    // to name a component that does not exist: the test copied the value out of
    // the code instead of out of the registry. `tests/design-integrity.test.ts`
    // is the one that checks it resolves.
    const design = createSeedDesign(() => crypto.randomUUID());
    expect(design.nodes).toHaveLength(1);
    expect(design.nodes[0]?.component).toBe("traffic.client");
  });

  it("leaves params absent rather than empty, because storage is sparse", () => {
    expect(createSeedDesign(() => crypto.randomUUID()).nodes[0]).not.toHaveProperty("params");
  });

  it("gets a fresh id each time", () => {
    expect(createSeedDesign(() => crypto.randomUUID()).id).not.toBe(
      createSeedDesign(() => crypto.randomUUID()).id,
    );
  });
});
