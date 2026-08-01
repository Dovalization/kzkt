import { describe, expect, it } from "vitest";

import { canonicalSceneForm, hashScene, shortHash } from "@/engine/content-hash";
import { createSeedScene } from "@/engine/new-scene";

import type { Scene } from "@/engine/schema";

const sceneWith = (overrides: Partial<Scene>): Scene => ({
  ...createSeedScene(() => crypto.randomUUID(), "Fixed"),
  ...overrides,
});

describe("content hash", () => {
  it("ignores layout, because moving a node is not redesigning", async () => {
    const base = sceneWith({ id: "scene-1" });
    const nudged: Scene = { ...base, layout: { "node-1": { x: 4, y: 9 } } };

    expect(await hashScene(nudged)).toBe(await hashScene(base));
  });

  it("changes when the topology changes", async () => {
    const base = sceneWith({ id: "scene-1" });
    const renamed: Scene = { ...base, title: "Something else" };

    expect(await hashScene(renamed)).not.toBe(await hashScene(base));
  });

  it("does not depend on the order properties were built in", async () => {
    const forwards = sceneWith({ id: "scene-1", title: "A", scenarioId: "s" });
    const backwards: Scene = {
      scenarioId: "s",
      edges: forwards.edges,
      nodes: forwards.nodes,
      title: "A",
      id: "scene-1",
      schema: "sdc/scene@1",
    };

    expect(canonicalSceneForm(backwards)).toBe(canonicalSceneForm(forwards));
  });

  it("refuses a non-finite number rather than hashing it inconsistently", () => {
    const base = sceneWith({ id: "scene-1" });
    // Reaching past the schema on purpose: this is the case where a bad value
    // has already got in, and the hash must not paper over it.
    const withNaN: Scene = {
      ...base,
      nodes: base.nodes.map((node) => ({ ...node, replicas: Number.NaN })),
    };

    expect(() => canonicalSceneForm(withNaN)).toThrow(/non-finite/);
  });

  it("is quotable at six characters", async () => {
    const hash = await hashScene(sceneWith({ id: "scene-1" }));
    expect(shortHash(hash)).toHaveLength(6);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("a new scene", () => {
  it("is seeded with exactly one client node", () => {
    // This line asserted `client` and passed, which is how the seed scene came
    // to name a component that does not exist: the test copied the value out of
    // the code instead of out of the registry. `tests/scene-integrity.test.ts`
    // is the one that checks it resolves.
    const scene = createSeedScene(() => crypto.randomUUID());
    expect(scene.nodes).toHaveLength(1);
    expect(scene.nodes[0]?.component).toBe("traffic.client");
  });

  it("leaves params absent rather than empty, because storage is sparse", () => {
    expect(createSeedScene(() => crypto.randomUUID()).nodes[0]).not.toHaveProperty("params");
  });

  it("gets a fresh id each time", () => {
    expect(createSeedScene(() => crypto.randomUUID()).id).not.toBe(
      createSeedScene(() => crypto.randomUUID()).id,
    );
  });
});
