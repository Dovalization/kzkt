import { toComponentChange } from "kzkt/design/change-component";
import { applyCommand } from "kzkt/design/commands";
import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import type { Design, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

const REGISTRY = loadComponentRegistry();

const definition = (id: string): ComponentDefinition => {
  const found = REGISTRY.get(id);
  if (!found) throw new Error(`the registry should hold \`${id}\``);
  return found;
};

/** What the manifest import makes of a Redis fork that it does not know: A53, A54. */
const valkey = (extra: Partial<NodeInstance> = {}): NodeInstance => ({
  id: "valkey",
  component: "compute.app_server",
  replicas: 3,
  label: "valkey-cart",
  params: { serviceTimeP50Ms: 2, concurrency: 64 },
  provenance: {
    component: { source: "assumed" },
    serviceTimeP50Ms: { source: "measured" },
  },
  ...extra,
});

const design = (node: NodeInstance = valkey()): Design => ({
  schema: "sdc/design@1",
  title: "Cart",
  nodes: [{ id: "cart", component: "compute.app_server", replicas: 2 }, node],
  edges: [
    { id: "cart-valkey", from: { node: "cart" }, to: { node: "valkey" }, mode: "sync", fanout: 2 },
  ],
  layout: { valkey: { x: 40, y: 80 } },
});

const valkeyIn = (target: Design): NodeInstance | undefined =>
  target.nodes.find((each) => each.id === "valkey");

describe("setComponent", () => {
  it("changes the component, and keeps the node", () => {
    const start = design();
    const { design: changed } = applyCommand(start, {
      op: "setComponent",
      nodeId: "valkey",
      component: "cache.redis",
    });

    expect(valkeyIn(changed)).toMatchObject({
      id: "valkey",
      component: "cache.redis",
      replicas: 3,
      label: "valkey-cart",
    });
    expect(changed.edges).toEqual(start.edges);
    expect(changed.layout).toEqual(start.layout);
  });

  it("removes the entry that says the import assumed the component", () => {
    const { design: changed } = applyCommand(design(), {
      op: "setComponent",
      nodeId: "valkey",
      component: "cache.redis",
    });

    expect(valkeyIn(changed)?.provenance).toEqual({ serviceTimeP50Ms: { source: "measured" } });
  });

  it("puts the component and its entry back on an undo", () => {
    const start = design();
    const forward = applyCommand(start, {
      op: "setComponent",
      nodeId: "valkey",
      component: "cache.redis",
    });

    expect(applyCommand(forward.design, forward.inverse).design).toStrictEqual(start);
  });

  it("refuses a node that the design does not hold", () => {
    expect(() =>
      applyCommand(design(), { op: "setComponent", nodeId: "ghost", component: "cache.redis" }),
    ).toThrow(/no node `ghost`/);
  });
});

describe("toComponentChange", () => {
  it("removes each setting that the new component does not declare, then changes it", () => {
    const start = design();
    const { design: changed } = applyCommand(
      start,
      toComponentChange(valkey(), definition("cache.redis")),
    );
    const declared = new Set(definition("cache.redis").params.map((param) => param.key));

    expect(declared.has("serviceTimeP50Ms")).toBe(false);
    expect(valkeyIn(changed)).toEqual({
      id: "valkey",
      component: "cache.redis",
      replicas: 3,
      label: "valkey-cart",
    });
  });

  it("keeps a setting that both components declare", () => {
    const { design: changed } = applyCommand(
      design(),
      toComponentChange(valkey(), definition("compute.worker")),
    );
    const kept = Object.keys(valkeyIn(changed)?.params ?? {});
    const declared = definition("compute.worker").params.map((param) => param.key);

    expect(kept.length).toBeGreaterThan(0);
    expect(declared).toEqual(expect.arrayContaining(kept));
  });

  it("removes the entry of a setting that has no value", () => {
    const marked = valkey({
      params: { concurrency: 64 },
      provenance: { serviceTimeP50Ms: { source: "measured" } },
    });
    const { design: changed } = applyCommand(
      design(marked),
      toComponentChange(marked, definition("cache.redis")),
    );

    expect(valkeyIn(changed)).not.toHaveProperty("provenance");
  });

  it("is one command, so one undo puts the node back", () => {
    const start = design();
    const forward = applyCommand(start, toComponentChange(valkey(), definition("cache.redis")));

    expect(applyCommand(forward.design, forward.inverse).design).toStrictEqual(start);
  });

  it("is a plain setComponent when the node has no setting to remove", () => {
    const bare = valkey({ params: undefined, provenance: undefined });

    expect(toComponentChange(bare, definition("cache.redis"))).toEqual({
      op: "setComponent",
      nodeId: "valkey",
      component: "cache.redis",
    });
  });
});
