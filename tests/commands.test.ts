import { describe, expect, it } from "vitest";

import { applyCommands, CommandError } from "@/design/commands";
import { canonicalDesignForm } from "@/design/content-hash";
import { findIntegrityProblems } from "@/design/integrity";
import { loadComponentRegistry } from "@/registry/loader";

import type { Design, Edge, NodeInstance } from "@/design/design";
import type { Command } from "@/design/history";

/**
 * The reducer is pure, so it tests headlessly — no canvas, no store, no React.
 * That is the whole return on the `engine/` fence, and the reason to keep it.
 */

const REGISTRY = loadComponentRegistry();

const node = (id: string, component: string): NodeInstance => ({ id, component, replicas: 1 });

const edge = (id: string, from: string, to: string): Edge => ({
  id,
  from: { node: from },
  to: { node: to },
  mode: "sync",
  fanout: { bySegment: { default: 1 } },
});

/** A client calling an app server calling a store — the chain step 5 solves. */
const chain = (): Design => ({
  schema: "sdc/design@1",
  id: "design-1",
  title: "Chain",
  nodes: [
    node("client", "traffic.client"),
    node("api", "compute.app_server"),
    node("db", "storage.nosql"),
  ],
  edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db")],
});

const apply = (design: Design, ...commands: Command[]) => applyCommands(design, commands);

describe("applyCommand", () => {
  it("leaves the design it was given alone", () => {
    const before = chain();
    const snapshot = canonicalDesignForm(before);

    apply(
      before,
      { op: "setReplicas", nodeId: "api", replicas: 9 },
      { op: "removeNode", nodeId: "db" },
      { op: "move", nodeId: "client", to: { x: 10, y: 20 } },
    );

    expect(canonicalDesignForm(before)).toBe(snapshot);
  });

  it("gives the same answer twice, which is what makes replay undo", () => {
    const commands: Command[] = [
      { op: "addNode", node: node("cache", "storage.nosql"), layout: { x: 1, y: 2 } },
      { op: "addEdge", edge: edge("api-cache", "api", "cache") },
      { op: "setParam", nodeId: "cache", key: "hitRate", value: 0.9 },
    ];

    const first = apply(chain(), ...commands).design;
    const second = apply(chain(), ...commands).design;

    expect(canonicalDesignForm(second)).toBe(canonicalDesignForm(first));
  });

  it("holds the design invariants across every command", () => {
    // The property the reducer exists to maintain, asserted against the real
    // registry rather than a stub — an edge left dangling or a component id
    // that stops resolving fails here, not three layers downstream in a solver
    // that returns NaN.
    const { design } = apply(
      chain(),
      { op: "addNode", node: node("queue", "storage.nosql") },
      { op: "addEdge", edge: edge("api-queue", "api", "queue") },
      {
        op: "setContainer",
        container: { id: "zone", label: "Backend", kind: "trust_zone", children: ["api", "db"] },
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
      node: node("cache", "storage.nosql"),
      layout: { x: 40, y: 80 },
    });

    expect(design.nodes.map((each) => each.id)).toContain("cache");
    expect(design.layout).toEqual({ cache: { x: 40, y: 80 } });
    expect([...dirty.nodes]).toEqual(["cache"]);
  });

  it("refuses an id already in the design, rather than shadowing it", () => {
    expect(() => apply(chain(), { op: "addNode", node: node("api", "traffic.client") })).toThrow(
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

  it("evicts it from any container holding it", () => {
    const { design, dirty } = apply(
      chain(),
      {
        op: "setContainer",
        container: { id: "zone", label: "Backend", kind: "trust_zone", children: ["api", "db"] },
      },
      { op: "removeNode", nodeId: "api" },
    );

    expect(design.containers?.[0]?.children).toEqual(["db"]);
    expect([...dirty.containers]).toEqual(["zone"]);
  });

  it("leaves no layout entry behind, and no empty layout either", () => {
    const positioned = apply(chain(), { op: "move", nodeId: "api", to: { x: 5, y: 5 } }).design;
    const { design } = apply(positioned, { op: "removeNode", nodeId: "api" });

    expect("layout" in design).toBe(false);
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
});

describe("patchEdge", () => {
  const withTimeout = () =>
    apply(chain(), {
      op: "patchEdge",
      edgeId: "api-db",
      patch: { timeoutMs: { bySegment: { default: 250 } } },
    }).design;

  it("leaves untouched fields alone", () => {
    const { design } = apply(withTimeout(), {
      op: "patchEdge",
      edgeId: "api-db",
      patch: { mode: "async" },
    });
    const patchedEdge = design.edges.find((each) => each.id === "api-db");

    expect(patchedEdge?.mode).toBe("async");
    expect(patchedEdge?.timeoutMs).toEqual({ bySegment: { default: 250 } });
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
      patch: { to: { node: "client" } },
    });

    expect([...dirty.nodes].sort()).toEqual(["api", "client", "db"]);
  });

  it("refuses a rewiring that points at nothing", () => {
    expect(() =>
      apply(chain(), { op: "patchEdge", edgeId: "api-db", patch: { to: { node: "ghost" } } }),
    ).toThrow(/no node `ghost`/);
  });
});

describe("setContainer", () => {
  const zone = {
    id: "zone",
    label: "Backend",
    kind: "trust_zone" as const,
    children: ["api", "db"],
  };

  it("dirties the members that joined, not just the box", () => {
    const { dirty } = apply(chain(), { op: "setContainer", container: zone });

    expect([...dirty.containers]).toEqual(["zone"]);
    expect([...dirty.nodes].sort()).toEqual(["api", "db"]);
  });

  it("dirties the members that left when the same box is rewritten", () => {
    const { design, dirty } = apply(
      chain(),
      { op: "setContainer", container: zone },
      { op: "setContainer", container: { ...zone, children: ["api"] } },
    );

    expect(design.containers).toHaveLength(1);
    expect([...dirty.nodes].sort()).toEqual(["api", "db"]);
  });

  it("refuses a child that is not in the design", () => {
    expect(() =>
      apply(chain(), { op: "setContainer", container: { ...zone, children: ["ghost"] } }),
    ).toThrow(/child `ghost`/);
  });
});

describe("move", () => {
  it("repaints the node without changing what the design is", () => {
    // Identity and repaint are different questions, and this is the command
    // where they disagree: `layout` is outside the content hash and inside the
    // dirty set.
    const before = chain();
    const { design, dirty } = apply(before, { op: "move", nodeId: "api", to: { x: 12, y: 34 } });

    expect(canonicalDesignForm(design)).toBe(canonicalDesignForm(before));
    expect([...dirty.nodes]).toEqual(["api"]);
  });
});

describe("batch", () => {
  it("folds its commands and unions what they dirtied", () => {
    const { design, dirty } = apply(chain(), {
      op: "batch",
      label: "insert a cache",
      commands: [
        { op: "addNode", node: node("cache", "storage.nosql") },
        { op: "addEdge", edge: edge("api-cache", "api", "cache") },
      ],
    });

    expect(design.nodes).toHaveLength(4);
    expect([...dirty.nodes].sort()).toEqual(["api", "cache"]);
    expect([...dirty.edges]).toEqual(["api-cache"]);
  });

  it("is all-or-nothing, because nothing was ever mutated to roll back", () => {
    const before = chain();
    const snapshot = canonicalDesignForm(before);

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

    expect(canonicalDesignForm(before)).toBe(snapshot);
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

  it("refuses an edge that is not there", () => {
    expect(() => apply(chain(), { op: "removeEdge", edgeId: "ghost" })).toThrow(/no edge `ghost`/);
  });
});
