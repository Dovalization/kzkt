import type { Design, Edge, Group, NodeInstance } from "./design";

/**
 * One element of a design, by its id.
 *
 * A linear scan, which is what a one-off lookup wants. The solver reaches for
 * every node in a loop and builds a `DesignIndex` for that reason; a Map built
 * per call here would cost more than the scan it replaced.
 *
 * Named because it was written twenty-three times in three different lambda
 * conventions, and because what a caller does about absence is not part of the
 * lookup: `commands.ts` throws a `CommandError`, `fix.ts` a plain one, and the
 * board and the inspector treat a missing element as a legitimate answer.
 */
export const nodeById = (design: Pick<Design, "nodes">, id: string): NodeInstance | undefined =>
  design.nodes.find((node) => node.id === id);

export const edgeById = (design: Pick<Design, "edges">, id: string): Edge | undefined =>
  design.edges.find((edge) => edge.id === id);

export const groupById = (design: Pick<Design, "groups">, id: string): Group | undefined =>
  (design.groups ?? []).find((group) => group.id === id);
