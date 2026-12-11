import { applyCommands } from "kzkt/design/commands";
import { planCopyRequestClass, planRemoveRequestClass } from "kzkt/design/segment-commands";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";

/** A new request class starts on the paths of the first, and a removed one leaves each edge (A70). */

const edge = (id: string, extra: Partial<Edge> = {}): Edge => ({
  id,
  from: { node: "api" },
  to: { node: "db" },
  mode: "sync",
  fanout: 1,
  ...extra,
});

const design = (...edges: Edge[]): Design => ({
  schema: "sdc/design@1",
  title: "Classes",
  nodes: [
    { id: "api", component: "compute.app_server", replicas: 1 },
    { id: "db", component: "storage.sql", replicas: 1 },
  ],
  edges,
});

const edgesAfter = (start: Design, commands: ReturnType<typeof planCopyRequestClass>): Edge[] =>
  applyCommands(start, commands).design.edges;

describe("a new class copies the first class's settings on each edge", () => {
  it("copies each per-class entry, and the class on a restricted path", () => {
    const start = design(
      edge("e", {
        carries: ["checkout"],
        fanout: { bySegment: { checkout: 3, status: 1 }, default: 1 },
        timeoutMs: { bySegment: { checkout: 800 } },
        retry: { bySegment: { checkout: { attempts: 2 } } },
      }),
    );

    expect(edgesAfter(start, planCopyRequestClass(start, "checkout", "segment-1"))).toEqual([
      edge("e", {
        carries: ["checkout", "segment-1"],
        fanout: { bySegment: { checkout: 3, status: 1, "segment-1": 3 }, default: 1 },
        timeoutMs: { bySegment: { checkout: 800, "segment-1": 800 } },
        retry: { bySegment: { checkout: { attempts: 2 }, "segment-1": { attempts: 2 } } },
      }),
    ]);
  });

  it("writes nothing where a value already holds for each class", () => {
    const start = design(edge("scalar", { fanout: 4, timeoutMs: 300 }), edge("open"));

    expect(planCopyRequestClass(start, "checkout", "segment-1")).toEqual([]);
  });

  it("keeps the mark of an imported guess, because a copy states no figure", () => {
    const provenance = { fanout: { source: "assumed" as const } };
    const start = design(edge("e", { fanout: { bySegment: { checkout: 2 } }, provenance }));

    expect(
      edgesAfter(start, planCopyRequestClass(start, "checkout", "segment-1"))[0]?.provenance,
    ).toEqual(provenance);
  });

  it("goes back with one undo", () => {
    const start = design(
      edge("e", { carries: ["checkout"], fanout: { bySegment: { checkout: 3 } } }),
    );
    const copied = applyCommands(start, planCopyRequestClass(start, "checkout", "segment-1"));

    expect(applyCommands(copied.design, [copied.inverse]).design).toEqual(start);
  });
});

describe("a removed class leaves each edge", () => {
  it("takes its entry and its place on a restricted path", () => {
    const start = design(
      edge("e", {
        carries: ["checkout", "status"],
        fanout: { bySegment: { checkout: 3, status: 1 } },
      }),
    );

    expect(edgesAfter(start, planRemoveRequestClass(start, "status"))).toEqual([
      edge("e", { carries: ["checkout"], fanout: { bySegment: { checkout: 3 } } }),
    ]);
  });

  it("writes nothing to an edge that never named it", () => {
    expect(planRemoveRequestClass(design(edge("e", { fanout: 2 })), "status")).toEqual([]);
  });
});
