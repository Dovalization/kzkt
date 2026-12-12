import type { Design, Edge } from "./design";

/**
 * Which objects the renderer has to repaint — a lower bound on what changed,
 * never an exact account. Where a command's blast radius is arguable this errs
 * wide, for the reason Phase 15 gives.
 */
export interface DirtySet {
  nodes: Set<string>;
  edges: Set<string>;
  groups: Set<string>;
}

export const buildDirtySet = (parts: Partial<DirtySet>): DirtySet => ({
  nodes: parts.nodes ?? new Set(),
  edges: parts.edges ?? new Set(),
  groups: parts.groups ?? new Set(),
});

export const buildEmptyDirtySet = (): DirtySet => buildDirtySet({});

/** Everything in a design, for when a whole document arrives at once. */
export const buildWholeDesignDirtySet = (design: Design): DirtySet =>
  buildDirtySet({
    nodes: new Set(design.nodes.map((node) => node.id)),
    edges: new Set(design.edges.map((edge) => edge.id)),
    groups: new Set((design.groups ?? []).map((group) => group.id)),
  });

export const mergeDirty = (left: DirtySet, right: DirtySet): DirtySet => ({
  nodes: new Set([...left.nodes, ...right.nodes]),
  edges: new Set([...left.edges, ...right.edges]),
  groups: new Set([...left.groups, ...right.groups]),
});

// Both endpoints repaint alongside the edge: a port draws differently once
// something is plugged into it, so an edge appearing or leaving changes the
// nodes at each end even though neither of them was edited.
export const buildEdgeDirtySet = (...edges: Edge[]): DirtySet =>
  buildDirtySet({
    edges: new Set(edges.map((edge) => edge.id)),
    nodes: new Set(edges.flatMap((edge) => [edge.from.nodeId, edge.to.nodeId])),
  });
