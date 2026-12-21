import { describe, expect, it } from "vitest";

import { toSelectionSubject } from "@/components/canvas/inspector-subject";

import type { Selection } from "@/board/store";

const selectionOf = ({
  nodes = [],
  edges = [],
  groups = [],
}: {
  nodes?: string[];
  edges?: string[];
  groups?: string[];
}): Selection => ({ nodes: new Set(nodes), edges: new Set(edges), groups: new Set(groups) });

describe("the inspector's subject for a selection", () => {
  it.each([
    ["nothing", selectionOf({}), undefined],
    ["one node", selectionOf({ nodes: ["a"] }), { kind: "node", id: "a" }],
    ["one edge", selectionOf({ edges: ["e"] }), { kind: "edge", id: "e" }],
    ["one group", selectionOf({ groups: ["g"] }), { kind: "group", id: "g" }],
    ["several nodes", selectionOf({ nodes: ["a", "b"] }), { kind: "nodes" }],
    ["two edges", selectionOf({ edges: ["e", "f"] }), undefined],
    ["two groups", selectionOf({ groups: ["g", "h"] }), undefined],
    ["a node and an edge", selectionOf({ nodes: ["a"], edges: ["e"] }), undefined],
    ["a node and a group", selectionOf({ nodes: ["a"], groups: ["g"] }), undefined],
    ["an edge and a group", selectionOf({ edges: ["e"], groups: ["g"] }), undefined],
    ["two nodes and an edge", selectionOf({ nodes: ["a", "b"], edges: ["e"] }), undefined],
  ])("is right for %s", (_shape, selection, subject) => {
    expect(toSelectionSubject(selection)).toEqual(subject);
  });
});
