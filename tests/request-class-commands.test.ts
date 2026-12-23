import { applyCommands } from "kzkt/design/commands";
import { planRequestClassChange, toRequestClassChange } from "kzkt/design/request-class-commands";
import { describe, expect, it } from "vitest";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";

/** A new request class starts on the paths of the first, and a removed one leaves each edge (A70). */

const copy = (start: Design, from: string, to: string) =>
  planRequestClassChange(start, { copiedFrom: from, added: [to], removed: [], weights: {} });

const remove = (start: Design, id: string) =>
  planRequestClassChange(start, { copiedFrom: undefined, added: [], removed: [id], weights: {} });

const edge = (id: string, extra: Partial<Edge> = {}): Edge => ({
  id,
  from: { nodeId: "api" },
  to: { nodeId: "db" },
  mode: "sync",
  fanout: 1,
  ...extra,
});

const design = (...edges: Edge[]): Design => ({
  title: "Classes",
  nodes: [
    { id: "api", componentId: "app-server", replicas: 1 },
    { id: "db", componentId: "sql-store", replicas: 1 },
  ],
  edges,
});

const edgesAfter = (start: Design, commands: ReturnType<typeof planRequestClassChange>): Edge[] =>
  applyCommands(start, commands).design.edges;

describe("a new class copies the first class's settings on each edge", () => {
  it("copies each per-class entry, and the class on a restricted path", () => {
    const start = design(
      edge("e", {
        carries: ["checkout"],
        fanout: { byRequestClass: { checkout: 3, status: 1 }, default: 1 },
        timeoutMs: { byRequestClass: { checkout: 800 } },
        retry: { byRequestClass: { checkout: { attempts: 2 } } },
      }),
    );

    expect(edgesAfter(start, copy(start, "checkout", "request-class-1"))).toEqual([
      edge("e", {
        carries: ["checkout", "request-class-1"],
        fanout: { byRequestClass: { checkout: 3, status: 1, "request-class-1": 3 }, default: 1 },
        timeoutMs: { byRequestClass: { checkout: 800, "request-class-1": 800 } },
        retry: {
          byRequestClass: { checkout: { attempts: 2 }, "request-class-1": { attempts: 2 } },
        },
      }),
    ]);
  });

  it("writes nothing where a value already holds for each class", () => {
    const start = design(edge("scalar", { fanout: 4, timeoutMs: 300 }), edge("open"));

    expect(copy(start, "checkout", "request-class-1")).toEqual([]);
  });

  it("leaves a restricted path that does not carry the copied class", () => {
    const start = design(edge("e", { carries: ["status"] }));

    expect(copy(start, "checkout", "request-class-1")).toEqual([]);
  });

  it("keeps the mark of an imported guess, because a copy states no figure", () => {
    const provenance = { fanout: { source: "assumed" as const } };
    const start = design(edge("e", { fanout: { byRequestClass: { checkout: 2 } }, provenance }));

    expect(edgesAfter(start, copy(start, "checkout", "request-class-1"))[0]?.provenance).toEqual(
      provenance,
    );
  });

  it("goes back with one undo", () => {
    const start = design(
      edge("e", { carries: ["checkout"], fanout: { byRequestClass: { checkout: 3 } } }),
    );
    const copied = applyCommands(start, copy(start, "checkout", "request-class-1"));

    expect(applyCommands(copied.design, [copied.inverse]).design).toEqual(start);
  });
});

describe("a removed class leaves each edge", () => {
  it("takes its entry and its place on a restricted path", () => {
    const start = design(
      edge("e", {
        carries: ["checkout", "status"],
        fanout: { byRequestClass: { checkout: 3, status: 1 } },
      }),
    );

    expect(edgesAfter(start, remove(start, "status"))).toEqual([
      edge("e", { carries: ["checkout"], fanout: { byRequestClass: { checkout: 3 } } }),
    ]);
  });

  it("writes nothing to an edge that never named it", () => {
    expect(remove(design(edge("e", { fanout: 2 })), "status")).toEqual([]);
  });
});

describe("the read/write split keeps what the one class had (A70)", () => {
  const split = toRequestClassChange(["default"], ["read", "write"], {});

  it("gives reads and writes the values of the class they replace, and drops it", () => {
    const start = design(
      edge("e", {
        carries: ["default"],
        fanout: { byRequestClass: { default: 200 } },
        trafficShare: { byRequestClass: { default: 0.1 } },
      }),
    );

    expect(edgesAfter(start, planRequestClassChange(start, split))).toEqual([
      edge("e", {
        carries: ["read", "write"],
        fanout: { byRequestClass: { read: 200, write: 200 } },
        trafficShare: { byRequestClass: { read: 0.1, write: 0.1 } },
      }),
    ]);
  });

  it("plans nothing when the classes stay the same", () => {
    const start = design(edge("e", { fanout: { byRequestClass: { read: 3, write: 1 } } }));

    expect(
      planRequestClassChange(start, toRequestClassChange(["read", "write"], ["read", "write"], {})),
    ).toEqual([]);
  });
});

describe("a node's rate limit for each class keeps its total when the classes change", () => {
  const withApiLimit = (rateLimitRps: NodeInstance["rateLimitRps"]): Design => {
    const start = design(edge("e"));
    return {
      ...start,
      nodes: start.nodes.map((node) =>
        node.id === "api" && rateLimitRps !== undefined ? { ...node, rateLimitRps } : node,
      ),
    };
  };
  const apiLimitAfter = (start: Design, change: Parameters<typeof planRequestClassChange>[1]) =>
    applyCommands(start, planRequestClassChange(start, change)).design.nodes.find(
      (node) => node.id === "api",
    )?.rateLimitRps;

  it("divides the limit of a split class by the traffic shares of the new classes", () => {
    const start = withApiLimit({ byRequestClass: { default: 100, batch: 20 } });
    const split = toRequestClassChange(["default", "batch"], ["read", "write", "batch"], {
      read: 1300,
      write: 700,
      batch: 50,
    });

    expect(apiLimitAfter(start, split)).toEqual({
      byRequestClass: { batch: 20, read: 65, write: 35 },
    });
  });

  it("divides the limit between the class and a new one when the class stays", () => {
    const start = withApiLimit({ byRequestClass: { default: 90 } });
    const added = toRequestClassChange(["default"], ["default", "batch"], {
      default: 2000,
      batch: 1000,
    });

    expect(apiLimitAfter(start, added)).toEqual({ byRequestClass: { default: 60, batch: 30 } });
  });

  it("drops a removed class, and the limit goes when no class is left in it", () => {
    const start = withApiLimit({ byRequestClass: { read: 65, batch: 20 } });

    expect(apiLimitAfter(start, toRequestClassChange(["read", "batch"], ["read"], {}))).toEqual({
      byRequestClass: { read: 65 },
    });
    expect(
      apiLimitAfter(
        withApiLimit({ byRequestClass: { batch: 20 } }),
        toRequestClassChange(["read", "batch"], ["read"], {}),
      ),
    ).toBeUndefined();
  });

  it("rounds each part to 0.01 and gives the last class the remainder, so the total is exact", () => {
    const start = withApiLimit({ byRequestClass: { default: 100 } });
    const thirds = toRequestClassChange(["default"], ["reads", "writes", "batch"], {
      reads: 1,
      writes: 1,
      batch: 1,
    });
    const parts = apiLimitAfter(start, thirds);

    expect(parts).toEqual({ byRequestClass: { reads: 33.33, writes: 33.33, batch: 33.34 } });
    expect(
      typeof parts === "object" &&
        Object.values(parts.byRequestClass).reduce((total, part) => total + part, 0),
    ).toBe(100);
  });

  it("leaves a limit for all traffic as it is", () => {
    const start = withApiLimit(100);

    expect(
      planRequestClassChange(start, toRequestClassChange(["default"], ["read", "write"], {})),
    ).toEqual([]);
  });
});
