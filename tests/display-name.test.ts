import {
  buildEdgeDisplayName,
  formatEdgeDisplayName,
  getEdgeDisplayName,
} from "kzkt/design/display-name";
import { describe, expect, it } from "vitest";

import type { Edge } from "kzkt/design/design";

const edge = (id: string, from: string, to: string, label?: string): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...(label === undefined ? {} : { label }),
});

const nameNode = (nodeId: string): string => nodeId.toUpperCase();

describe("an edge's display name", () => {
  it("is its ends, and its label does not change that", () => {
    const labelled = edge("ab", "a", "b", "reads");

    expect(buildEdgeDisplayName(labelled, [labelled], nameNode)).toEqual({ ends: "A → B" });
  });

  it("adds the label when another edge joins the same ends in the same direction", () => {
    const reads = edge("reads", "a", "b", "reads");
    const edges = [edge("writes", "a", "b", "writes"), reads];

    expect(formatEdgeDisplayName(buildEdgeDisplayName(reads, edges, nameNode))).toBe(
      "A → B · reads",
    );
  });

  it("counts in document order when the edge has no label", () => {
    const edges = [
      edge("first", "a", "b"),
      edge("second", "a", "b", "reads"),
      edge("third", "a", "b"),
    ];

    expect(
      edges.map((each) => formatEdgeDisplayName(buildEdgeDisplayName(each, edges, nameNode))),
    ).toEqual(["A → B (1 of 3)", "A → B · reads", "A → B (3 of 3)"]);
  });

  it("treats the reverse direction as another connection", () => {
    const forward = edge("forward", "a", "b");
    const edges = [forward, edge("back", "b", "a")];

    expect(buildEdgeDisplayName(forward, edges, nameNode)).toEqual({ ends: "A → B" });
  });

  it("is a short id for an edge the design does not hold", () => {
    expect(getEdgeDisplayName("0123456789abcdef", { nodes: [], edges: [] }, new Map())).toBe(
      "01234567",
    );
  });
});
