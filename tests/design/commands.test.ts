import { toCanonicalDesignForm } from "kzkt/design/canonical-form";
import { CommandError } from "kzkt/design/command-result";
import { applyCommands } from "kzkt/design/commands";
import { findIntegrityProblems } from "kzkt/design/integrity";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * The reducer is pure, so it tests headlessly — no canvas, no store, no React.
 * That is the whole return on the `engine/` fence, and the reason to keep it.
 */

const REGISTRY = buildComponentRegistry();

const node = (id: string, component: string): NodeInstance => ({
  id,
  componentId: component,
  replicas: 1,
});

const edge = (id: string, from: string, to: string): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: { byRequestClass: { default: 1 } },
});

/** A client calling an app server calling a store — the chain step 5 solves. */
const chain = (): Design => ({
  title: "Chain",
  nodes: [node("client", "client"), node("api", "app-server"), node("db", "nosql-store")],
  edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db")],
});

const apply = (design: Design, ...commands: Command[]) => applyCommands(design, commands);

describe("applyCommand", () => {
  it("leaves the design it was given alone", () => {
    const before = chain();
    const snapshot = toCanonicalDesignForm(before);

    apply(
      before,
      { op: "setReplicas", nodeId: "api", replicas: 9 },
      { op: "removeNode", nodeId: "db" },
      { op: "move", nodeId: "client", to: { x: 10, y: 20 } },
    );

    expect(toCanonicalDesignForm(before)).toBe(snapshot);
  });

  it("gives the same answer twice, which is what makes replay undo", () => {
    const commands: Command[] = [
      { op: "addNode", node: node("cache", "nosql-store"), layout: { x: 1, y: 2 } },
      { op: "addEdge", edge: edge("api-cache", "api", "cache") },
      { op: "setParam", nodeId: "cache", key: "hitRate", value: 0.9 },
    ];

    const first = apply(chain(), ...commands).design;
    const second = apply(chain(), ...commands).design;

    expect(toCanonicalDesignForm(second)).toBe(toCanonicalDesignForm(first));
  });

  it("holds the design invariants across every command", () => {
    // The property the reducer exists to maintain, asserted against the real
    // registry rather than a stub — an edge left dangling or a component id
    // that stops resolving fails here, not three layers downstream in a solver
    // that returns NaN.
    const { design } = apply(
      chain(),
      { op: "addNode", node: node("queue", "nosql-store") },
      { op: "addEdge", edge: edge("api-queue", "api", "queue") },
      {
        op: "setGroup",
        group: { id: "zone", label: "Backend", tags: ["trust-zone"], childIds: ["api", "db"] },
      },
      { op: "removeNode", nodeId: "db" },
    );

    expect(findIntegrityProblems(design, REGISTRY)).toEqual([]);
  });
});

describe("addNode", () => {
  it("seats the node and its position together", () => {
    const { design, dirty } = apply(chain(), {
      op: "addNode",
      node: node("cache", "nosql-store"),
      layout: { x: 40, y: 80 },
    });

    expect(design.nodes.map((each) => each.id)).toContain("cache");
    expect(design.layout).toEqual({ cache: { x: 40, y: 80 } });
    expect([...dirty.nodes]).toEqual(["cache"]);
  });

  it("refuses an id already in the design, rather than shadowing it", () => {
    expect(() => apply(chain(), { op: "addNode", node: node("api", "client") })).toThrow(
      CommandError,
    );
  });
});

describe("removeNode", () => {
  it("takes the node's edges with it", () => {
    const { design, dirty } = apply(chain(), { op: "removeNode", nodeId: "api" });

    expect(design.nodes.map((each) => each.id)).toEqual(["client", "db"]);
    expect(design.edges).toEqual([]);
    expect([...dirty.edges].sort()).toEqual(["api-db", "client-api"]);
  });

  it("evicts it from any group holding it", () => {
    const { design, dirty } = apply(
      chain(),
      {
        op: "setGroup",
        group: { id: "zone", label: "Backend", tags: ["trust-zone"], childIds: ["api", "db"] },
      },
      { op: "removeNode", nodeId: "api" },
    );

    expect(design.groups?.[0]?.childIds).toEqual(["db"]);
    expect([...dirty.groups]).toEqual(["zone"]);
  });

  it("leaves no layout entry behind, and no empty layout either", () => {
    const positioned = apply(chain(), { op: "move", nodeId: "api", to: { x: 5, y: 5 } }).design;
    const { design } = apply(positioned, { op: "removeNode", nodeId: "api" });

    expect("layout" in design).toBe(false);
  });

  it("takes the routes of the edges it takes", () => {
    const routed: Design = {
      ...chain(),
      routes: { "client-api": { to: { side: "left" } }, "api-db": { from: { side: "right" } } },
    };
    const { design } = apply(routed, { op: "removeNode", nodeId: "api" });

    expect("routes" in design).toBe(false);
  });

  it("refuses a node that is not there", () => {
    expect(() => apply(chain(), { op: "removeNode", nodeId: "ghost" })).toThrow(/no node `ghost`/);
  });
});

describe("setParam", () => {
  it("writes only the key it was given", () => {
    const { design } = apply(
      chain(),
      { op: "setParam", nodeId: "db", key: "shards", value: 4 },
      { op: "setParam", nodeId: "db", key: "keySkew", value: 0.2 },
    );

    expect(design.nodes.find((each) => each.id === "db")?.params).toEqual({
      shards: 4,
      keySkew: 0.2,
    });
  });
});

describe("setReplicas", () => {
  it("allows zero, which is a design decision rather than missing data", () => {
    const { design } = apply(chain(), { op: "setReplicas", nodeId: "api", replicas: 0 });
    expect(design.nodes.find((each) => each.id === "api")?.replicas).toBe(0);
  });

  it("refuses a fraction of an instance", () => {
    expect(() => apply(chain(), { op: "setReplicas", nodeId: "api", replicas: 2.5 })).toThrow(
      /whole number/,
    );
  });

  it("refuses a negative count", () => {
    expect(() => apply(chain(), { op: "setReplicas", nodeId: "api", replicas: -1 })).toThrow(
      CommandError,
    );
  });
});

describe("setNodeOwners", () => {
  it("drops a blank name from the list", () => {
    const { design } = apply(chain(), {
      op: "setNodeOwners",
      nodeId: "api",
      owners: ["Payments", "  "],
    });

    expect(design.nodes.find((each) => each.id === "api")?.owners).toEqual(["Payments"]);
  });
});

describe("setNodeLabel", () => {
  it("refuses a label that is only whitespace", () => {
    expect(() => apply(chain(), { op: "setNodeLabel", nodeId: "api", label: "   " })).toThrow(
      CommandError,
    );
  });
});

describe("addEdge", () => {
  it("dirties both ends, because a connected port draws differently", () => {
    const { dirty } = apply(chain(), {
      op: "addEdge",
      edge: edge("client-db", "client", "db"),
    });

    expect([...dirty.edges]).toEqual(["client-db"]);
    expect([...dirty.nodes].sort()).toEqual(["client", "db"]);
  });

  it("refuses an endpoint that is not in the design", () => {
    expect(() => apply(chain(), { op: "addEdge", edge: edge("dangling", "api", "ghost") })).toThrow(
      /no node `ghost`/,
    );
  });

  it("refuses the id of an edge that is in the design", () => {
    expect(() => apply(chain(), { op: "addEdge", edge: edge("api-db", "client", "db") })).toThrow(
      /already in this design/,
    );
  });
});

describe("patchEdge", () => {
  const withTimeout = () =>
    apply(chain(), {
      op: "patchEdge",
      edgeId: "api-db",
      patch: { timeoutMs: { byRequestClass: { default: 250 } } },
    }).design;

  it("leaves untouched fields alone", () => {
    const { design } = apply(withTimeout(), {
      op: "patchEdge",
      edgeId: "api-db",
      patch: { mode: "async" },
    });
    const patchedEdge = design.edges.find((each) => each.id === "api-db");

    expect(patchedEdge?.mode).toBe("async");
    expect(patchedEdge?.timeoutMs).toEqual({ byRequestClass: { default: 250 } });
  });

  it("clears a field set to undefined, so the inspector can empty one", () => {
    // The distinction a plain spread destroys: `{ timeoutMs: undefined }` and
    // `{}` are the same object to `...`, so a cleared timeout would silently
    // keep its old value — and a wrong number is worse than a missing one,
    // because the solver will use it.
    const { design } = apply(withTimeout(), {
      op: "patchEdge",
      edgeId: "api-db",
      patch: { timeoutMs: undefined },
    });

    expect("timeoutMs" in (design.edges.find((each) => each.id === "api-db") ?? {})).toBe(false);
  });

  it("refuses to clear a field an edge cannot do without, and names it", () => {
    expect(() =>
      apply(chain(), { op: "patchEdge", edgeId: "api-db", patch: { mode: undefined } }),
    ).toThrow(/would leave this edge invalid — `mode`/);
  });

  it("refuses to rewrite the id the history log refers to", () => {
    expect(() =>
      apply(chain(), { op: "patchEdge", edgeId: "api-db", patch: { id: "renamed" } }),
    ).toThrow(/cannot be patched/);
  });

  it("dirties the ends it left as well as the ends it arrived at", () => {
    const { dirty } = apply(chain(), {
      op: "patchEdge",
      edgeId: "api-db",
      patch: { to: { nodeId: "client" } },
    });

    expect([...dirty.nodes].sort()).toEqual(["api", "client", "db"]);
  });

  it("refuses a rewiring that points at nothing", () => {
    expect(() =>
      apply(chain(), { op: "patchEdge", edgeId: "api-db", patch: { to: { nodeId: "ghost" } } }),
    ).toThrow(/no node `ghost`/);
  });
});

describe("setGroup", () => {
  const zone = {
    id: "zone",
    label: "Backend",
    tags: ["trust-zone"],
    childIds: ["api", "db"],
  };

  it("dirties the members that joined, not just the box", () => {
    const { dirty } = apply(chain(), { op: "setGroup", group: zone });

    expect([...dirty.groups]).toEqual(["zone"]);
    expect([...dirty.nodes].sort()).toEqual(["api", "db"]);
  });

  it("dirties the members that left when the same box is rewritten", () => {
    const { design, dirty } = apply(
      chain(),
      { op: "setGroup", group: zone },
      { op: "setGroup", group: { ...zone, childIds: ["api"] } },
    );

    expect(design.groups).toHaveLength(1);
    expect([...dirty.nodes].sort()).toEqual(["api", "db"]);
  });

  it("refuses a child that is not in the design", () => {
    expect(() =>
      apply(chain(), { op: "setGroup", group: { ...zone, childIds: ["ghost"] } }),
    ).toThrow(/child `ghost`/);
  });

  it("refuses a child that is not in the design when the design has a group already", () => {
    expect(() =>
      apply(
        chain(),
        { op: "setGroup", group: zone },
        { op: "setGroup", group: { ...zone, childIds: ["ghost"] } },
      ),
    ).toThrow(/child `ghost`/);
  });
});

describe("removeGroup", () => {
  const zone = { id: "zone", label: "Backend", tags: ["trust-zone"], childIds: ["api", "db"] };

  it("leaves its children in the design, only ungrouped", () => {
    const { design } = apply(
      chain(),
      { op: "setGroup", group: zone },
      { op: "removeGroup", groupId: "zone" },
    );

    // Absent, not `[]`. Removing the last group hands back the design you
    // started with — an empty husk would move the content hash, so undoing a
    // group's creation would change the document's identity.
    expect(design.groups).toBeUndefined();
    expect(design.nodes.map((each) => each.id)).toEqual(["client", "api", "db"]);
  });

  it("evicts it from any group nesting it as a child", () => {
    const { design, dirty } = apply(
      chain(),
      { op: "setGroup", group: zone },
      { op: "setGroup", group: { id: "region", label: "Region", tags: [], childIds: ["zone"] } },
      { op: "removeGroup", groupId: "zone" },
    );

    expect(design.groups?.find((each) => each.id === "region")?.childIds).toEqual([]);
    expect([...dirty.groups].sort()).toEqual(["region", "zone"]);
  });

  it("reparents to top level any group naming it as parent", () => {
    const { design, dirty } = apply(
      chain(),
      { op: "setGroup", group: zone },
      {
        op: "setGroup",
        group: { id: "inner", label: "Inner", tags: [], childIds: [], parentId: "zone" },
      },
      { op: "removeGroup", groupId: "zone" },
    );

    expect(design.groups?.find((each) => each.id === "inner")?.parentId).toBeUndefined();
    expect([...dirty.groups].sort()).toEqual(["inner", "zone"]);
  });

  it("refuses a group that is not in the design", () => {
    expect(() => apply(chain(), { op: "removeGroup", groupId: "ghost" })).toThrow(
      /no group `ghost`/,
    );
  });
});

describe("move", () => {
  it("repaints the node without changing what the design is", () => {
    // Identity and repaint are different questions, and this is the command
    // where they disagree: `layout` is outside the content hash and inside the
    // dirty set.
    const before = chain();
    const { design, dirty } = apply(before, { op: "move", nodeId: "api", to: { x: 12, y: 34 } });

    expect(toCanonicalDesignForm(design)).toBe(toCanonicalDesignForm(before));
    expect([...dirty.nodes]).toEqual(["api"]);
  });
});

describe("batch", () => {
  it("folds its commands and unions what they dirtied", () => {
    const { design, dirty } = apply(chain(), {
      op: "batch",
      label: "insert a cache",
      commands: [
        { op: "addNode", node: node("cache", "nosql-store") },
        { op: "addEdge", edge: edge("api-cache", "api", "cache") },
      ],
    });

    expect(design.nodes).toHaveLength(4);
    expect([...dirty.nodes].sort()).toEqual(["api", "cache"]);
    expect([...dirty.edges]).toEqual(["api-cache"]);
  });

  it("is all-or-nothing, because nothing was ever mutated to roll back", () => {
    const before = chain();
    const snapshot = toCanonicalDesignForm(before);

    expect(() =>
      apply(before, {
        op: "batch",
        label: "half a change",
        commands: [
          { op: "setReplicas", nodeId: "api", replicas: 4 },
          { op: "removeNode", nodeId: "ghost" },
        ],
      }),
    ).toThrow(CommandError);

    expect(toCanonicalDesignForm(before)).toBe(snapshot);
  });

  it("nests, since a batch is a command like any other", () => {
    const { design } = apply(chain(), {
      op: "batch",
      label: "outer",
      commands: [
        {
          op: "batch",
          label: "inner",
          commands: [{ op: "setReplicas", nodeId: "api", replicas: 3 }],
        },
      ],
    });

    expect(design.nodes.find((each) => each.id === "api")?.replicas).toBe(3);
  });
});

describe("removeEdge", () => {
  it("takes the edge and repaints both ends", () => {
    const { design, dirty } = apply(chain(), { op: "removeEdge", edgeId: "api-db" });

    expect(design.edges.map((each) => each.id)).toEqual(["client-api"]);
    expect([...dirty.nodes].sort()).toEqual(["api", "db"]);
  });

  it("takes the edge's route with it, and leaves no empty routes behind", () => {
    // F1 in the Phase 52 record: a route left behind names an edge the design does not have.
    const routed: Design = { ...chain(), routes: { "api-db": { from: { side: "right" } } } };
    const { design } = apply(routed, { op: "removeEdge", edgeId: "api-db" });

    expect("routes" in design).toBe(false);
  });

  it("keeps the routes of the other edges", () => {
    const routed: Design = {
      ...chain(),
      routes: { "client-api": { to: { side: "left" } }, "api-db": { from: { side: "right" } } },
    };
    const { design } = apply(routed, { op: "removeEdge", edgeId: "api-db" });

    expect(design.routes).toEqual({ "client-api": { to: { side: "left" } } });
  });

  it("refuses an edge that is not there", () => {
    expect(() => apply(chain(), { op: "removeEdge", edgeId: "ghost" })).toThrow(/no edge `ghost`/);
  });
});

describe("reverseEdge", () => {
  it("swaps the route's ends with the edge's, and walks the bends the other way", () => {
    const start: Design = {
      ...chain(),
      routes: {
        "api-db": {
          from: { side: "right", slot: 0 },
          to: { side: "left" },
          waypoints: [
            { x: 10, y: 20 },
            { x: 30, y: 40 },
          ],
        },
      },
    };

    const { design } = apply(start, { op: "reverseEdge", edgeId: "api-db" });

    expect(design.edges.find((each) => each.id === "api-db")?.from.nodeId).toBe("db");
    expect(design.routes?.["api-db"]).toEqual({
      from: { side: "left" },
      to: { side: "right", slot: 0 },
      waypoints: [
        { x: 30, y: 40 },
        { x: 10, y: 20 },
      ],
    });
  });

  it("writes no route for an edge that had none", () => {
    const { design } = apply(chain(), { op: "reverseEdge", edgeId: "api-db" });

    expect(design.routes).toBeUndefined();
  });
});

describe("setTitle", () => {
  /**
   * The header draws the title beside the wordmark with a separator between
   * them, so a blank one leaves a stray slash pointing at nothing. Refused in
   * the COMMAND rather than in the field, because a command also arrives by
   * relay and by replay, where no field is involved.
   */
  it("refuses a title that is blank, or only whitespace", () => {
    expect(() => applyCommands(chain(), [{ op: "setTitle", title: "" }])).toThrow(CommandError);
    expect(() => applyCommands(chain(), [{ op: "setTitle", title: "   " }])).toThrow(CommandError);
  });

  it("stores the title trimmed, so two names differing only in space are one name", () => {
    const { design } = applyCommands(chain(), [{ op: "setTitle", title: "  Payments path  " }]);

    expect(design.title).toBe("Payments path");
  });

  /** Nothing on the board draws it, so a rename repaints no node. */
  it("dirties nothing", () => {
    const { dirty } = applyCommands(chain(), [{ op: "setTitle", title: "Payments path" }]);

    expect(dirty.nodes.size).toBe(0);
    expect(dirty.edges.size).toBe(0);
    expect(dirty.groups.size).toBe(0);
  });
});
