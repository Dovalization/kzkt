import { toComponentChange } from "kzkt/design/change-component";
import { applyCommand } from "kzkt/design/commands";
import { findIntegrityProblems } from "kzkt/design/integrity";
import { getNode } from "kzkt/design/lookup";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import type { Design, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

const REGISTRY = buildComponentRegistry();

const definition = (id: string): ComponentDefinition => {
  const found = REGISTRY.get(id);
  if (!found) throw new Error(`the registry should hold \`${id}\``);
  return found;
};

/** What the manifest import makes of a Redis fork that it does not know: A53, A54. */
const valkey = (extra: Partial<NodeInstance> = {}): NodeInstance => ({
  id: "valkey",
  componentId: "app-server",
  replicas: 3,
  label: "valkey-cart",
  params: { serviceTimeP50Ms: 2, concurrency: 64 },
  provenance: {
    componentId: { source: "assumed" },
    serviceTimeP50Ms: { source: "measured" },
  },
  ...extra,
});

const design = (node: NodeInstance = valkey()): Design => ({
  title: "Cart",
  nodes: [{ id: "cart", componentId: "app-server", replicas: 2 }, node],
  edges: [
    {
      id: "cart-valkey",
      from: { nodeId: "cart" },
      to: { nodeId: "valkey" },
      mode: "sync",
      fanout: 2,
    },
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
      component: "cache",
    });

    expect(valkeyIn(changed)).toMatchObject({
      id: "valkey",
      componentId: "cache",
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
      component: "cache",
    });

    expect(valkeyIn(changed)?.provenance).toEqual({ serviceTimeP50Ms: { source: "measured" } });
  });

  it("puts the component and its entry back on an undo", () => {
    const start = design();
    const forward = applyCommand(start, {
      op: "setComponent",
      nodeId: "valkey",
      component: "cache",
    });

    expect(applyCommand(forward.design, forward.inverse).design).toStrictEqual(start);
  });

  it("refuses a node that the design does not hold", () => {
    expect(() =>
      applyCommand(design(), { op: "setComponent", nodeId: "ghost", component: "cache" }),
    ).toThrow(/no node `ghost`/);
  });
});

describe("toComponentChange", () => {
  it("removes each setting that the new component does not declare, then changes it", () => {
    const start = design();
    const { design: changed } = applyCommand(
      start,
      toComponentChange(valkey(), definition("cache"), start.edges),
    );
    const declared = new Set(definition("cache").params.map((param) => param.key));

    expect(declared.has("serviceTimeP50Ms")).toBe(false);
    expect(valkeyIn(changed)).toEqual({
      id: "valkey",
      componentId: "cache",
      replicas: 3,
      label: "valkey-cart",
    });
  });

  it("keeps a setting that both components declare", () => {
    const { design: changed } = applyCommand(
      design(),
      toComponentChange(valkey(), definition("worker"), design().edges),
    );
    const kept = Object.keys(valkeyIn(changed)?.params ?? {});
    const declared = definition("worker").params.map((param) => param.key);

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
      toComponentChange(marked, definition("cache"), design().edges),
    );

    expect(valkeyIn(changed)).not.toHaveProperty("provenance");
  });

  it("is one command, so one undo puts the node back", () => {
    const start = design();
    const forward = applyCommand(
      start,
      toComponentChange(valkey(), definition("cache"), start.edges),
    );

    expect(applyCommand(forward.design, forward.inverse).design).toStrictEqual(start);
  });

  describe("with edges that name a port", () => {
    /** `cart` calls the node, and the node calls the store. Each end names the port of its component. */
    const wired = (): Design => {
      const start = design(valkey({ params: undefined, provenance: undefined }));
      const call = { mode: "sync", fanout: 1 } as const;
      return {
        ...start,
        nodes: [...start.nodes, { id: "store", componentId: "sql-store", replicas: 1 }],
        edges: [
          {
            ...call,
            id: "in",
            from: { nodeId: "cart", port: "calls" },
            to: { nodeId: "valkey", port: "requests" },
            provenance: { to: { source: "measured" }, fanout: { source: "assumed" } },
          },
          {
            ...call,
            id: "out",
            from: { nodeId: "valkey", port: "calls" },
            to: { nodeId: "store", port: "queries" },
          },
        ],
      };
    };
    const change = (start: Design, id: string) =>
      applyCommand(
        start,
        toComponentChange(getNode(start, "valkey") as NodeInstance, definition(id), start.edges),
      );

    it.each([...REGISTRY.keys()])("leaves a design that the check reads: %s", (id) => {
      const start = wired();
      expect(findIntegrityProblems(start, REGISTRY)).toEqual([]);

      const forward = change(start, id);
      expect(findIntegrityProblems(forward.design, REGISTRY)).toEqual([]);
      expect(applyCommand(forward.design, forward.inverse).design).toStrictEqual(start);
    });

    it("takes only the names away that the new component does not have", () => {
      const { design: changed } = change(wired(), "sql-store");
      expect(changed.edges).toEqual([
        {
          ...wired().edges[0],
          to: { nodeId: "valkey" },
        },
        { ...wired().edges[1], from: { nodeId: "valkey" } },
      ]);
      // A worker has the same port out, and another one in.
      expect(change(wired(), "worker").design.edges).toEqual([
        { ...wired().edges[0], to: { nodeId: "valkey" } },
        wired().edges[1],
      ]);
    });
  });

  it("is a plain setComponent when the node has no setting to remove", () => {
    const bare = valkey({ params: undefined, provenance: undefined });

    expect(toComponentChange(bare, definition("cache"), design().edges)).toEqual({
      op: "setComponent",
      nodeId: "valkey",
      component: "cache",
    });
  });
});
