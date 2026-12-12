import { applyCommands } from "kzkt/design/commands";
import { planRequestClassChange, toRequestClassChange } from "kzkt/design/request-class-commands";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";

/** A new request class starts on the paths of the first, and a removed one leaves each edge (A70). */

const copy = (start: Design, from: string, to: string) =>
  planRequestClassChange(start, { copiedFrom: from, added: [to], removed: [] });

const remove = (start: Design, id: string) =>
  planRequestClassChange(start, { copiedFrom: undefined, added: [], removed: [id] });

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
  const split = toRequestClassChange(["default"], ["read", "write"]);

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
      planRequestClassChange(start, toRequestClassChange(["read", "write"], ["read", "write"])),
    ).toEqual([]);
  });
});
