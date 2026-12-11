import { toCanonicalDesignForm } from "kzkt/design/canonical-form";
import { createSeedDesign } from "kzkt/design/new-design";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";

const designWith = (overrides: Partial<Design>): Design => ({
  ...createSeedDesign(() => crypto.randomUUID(), "Fixed"),
  ...overrides,
});

describe("the canonical design form", () => {
  it("ignores layout, because moving a node is not redesigning", () => {
    const base = designWith({});
    const nudged: Design = { ...base, layout: { "node-1": { x: 4, y: 9 } } };

    expect(toCanonicalDesignForm(nudged)).toBe(toCanonicalDesignForm(base));
  });

  it("changes when the topology changes", () => {
    const base = designWith({});
    const renamed: Design = { ...base, title: "Something else" };

    expect(toCanonicalDesignForm(renamed)).not.toBe(toCanonicalDesignForm(base));
  });

  /**
   * Phase 15 made undo an inverse command, and `removeNode`'s inverse re-adds
   * by appending — so a deleted-then-restored node sits at the end of the
   * array. Comparing order-sensitively would report a change that is not one.
   */
  it("does not depend on the order of id-bearing arrays", () => {
    const base = designWith({
      nodes: [
        { id: "a", component: "traffic.client", replicas: 1 },
        { id: "b", component: "compute.app_server", replicas: 1 },
      ],
      edges: [],
    });
    const reordered: Design = { ...base, nodes: [...base.nodes].reverse() };

    expect(toCanonicalDesignForm(reordered)).toBe(toCanonicalDesignForm(base));
  });

  it("does not depend on the order properties were built in", async () => {
    const forwards = designWith({ title: "A", scenarioId: "s" });
    const backwards: Design = {
      scenarioId: "s",
      edges: forwards.edges,
      nodes: forwards.nodes,
      title: "A",
      schema: "sdc/design@1",
    };

    expect(toCanonicalDesignForm(backwards)).toBe(toCanonicalDesignForm(forwards));
  });

  it("refuses a non-finite number rather than canonicalising it inconsistently", () => {
    const base = designWith({});
    // Reaching past the schema on purpose: this is the case where a bad value
    // has already got in, and the canonical form must not paper over it.
    const withNaN: Design = {
      ...base,
      nodes: base.nodes.map((node) => ({ ...node, replicas: Number.NaN })),
    };

    expect(() => toCanonicalDesignForm(withNaN)).toThrow(/non-finite/);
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

  /**
   * The document's own id went with Phase 19 — a design is identified by where
   * it lives (FORMAT §3). What `idFactory` still mints is the client
   * node's id, and it has to be fresh for the same reason the document's did:
   * two designs built from the seed and then merged would otherwise collide.
   */
  it("mints a fresh node id each time", () => {
    expect(createSeedDesign(() => crypto.randomUUID()).nodes[0]?.id).not.toBe(
      createSeedDesign(() => crypto.randomUUID()).nodes[0]?.id,
    );
  });
});
