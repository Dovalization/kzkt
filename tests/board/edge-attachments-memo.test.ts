import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { buildEdgeAttachments } from "@/board/edge-attachments";

import type { Design } from "kzkt/design/design";

/**
 * That `buildEdgeAttachments` remembers, and that remembering is safe.
 *
 * It exists because `pickAt` runs on `pointermove` with no throttle and was
 * recomputing every anchor in the design each time — 29.8ms per move on 201
 * nodes, which is nearly two frames to answer what the pointer is over. The
 * routing cannot be skipped (a hit test needs the same `waypoints` the renderer
 * strokes), so what changed is how often it runs.
 *
 * Keyed on the design OBJECT, which is sound for one reason worth stating: every
 * mutation goes through a `Command` and returns a new design (invariant 8), so a
 * changed document is always a changed reference. A design mutated in place
 * would go stale, and nothing in this codebase does that.
 */
const components = buildComponentRegistry();

const design = (nodes: [string, string][], edges: [string, string, string][]): Design => ({
  title: "Anchors",
  nodes: nodes.map(([id, component]) => ({ id, componentId: component, replicas: 1 })),
  edges: edges.map(([id, from, to]) => ({
    id,
    from: { nodeId: from },
    to: { nodeId: to },
    mode: "sync",
    fanout: 1,
  })),
});

const chain = () =>
  design(
    [
      ["client", "client"],
      ["api", "app-server"],
      ["db", "nosql-store"],
    ],
    [
      ["client-api", "client", "api"],
      ["api-db", "api", "db"],
    ],
  );

describe("buildEdgeAttachments", () => {
  it("hands the same design the same map, rather than an equal one", () => {
    const held = chain();

    // Identity, not deep equality: an equal map recomputed each time would pass
    // a `toEqual` and would be the bug this exists to remove.
    expect(buildEdgeAttachments(held, components)).toBe(buildEdgeAttachments(held, components));
  });

  it("answers a different design separately", () => {
    const two = chain();
    const three = design(
      [
        ["client", "client"],
        ["api", "app-server"],
        ["db", "nosql-store"],
        ["cache", "cache"],
      ],
      [
        ["client-api", "client", "api"],
        ["api-db", "api", "db"],
        ["api-cache", "api", "cache"],
      ],
    );

    expect([...buildEdgeAttachments(two, components).keys()].sort()).toEqual([
      "api-db",
      "client-api",
    ]);
    expect([...buildEdgeAttachments(three, components).keys()].sort()).toEqual([
      "api-cache",
      "api-db",
      "client-api",
    ]);
  });

  it("re-answers an edited design, because an edit is a new object", () => {
    const before = chain();
    const attachments = buildEdgeAttachments(before, components);

    // What a `Command` produces: the same content plus one edge, as a new value.
    const after: Design = {
      ...before,
      edges: [
        ...before.edges,
        {
          id: "db-client",
          from: { nodeId: "db" },
          to: { nodeId: "client" },
          mode: "sync",
          fanout: 1,
        },
      ],
    };

    expect(buildEdgeAttachments(after, components)).not.toBe(attachments);
    expect(buildEdgeAttachments(after, components).has("db-client")).toBe(true);
  });
});
