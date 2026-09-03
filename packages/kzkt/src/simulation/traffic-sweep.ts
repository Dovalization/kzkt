import { solve } from "./solver";

import type { NodeStatus } from "kzkt/primitives";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { SolveInput, SolveResult } from "kzkt/simulation/output";

/**
 * Which node gives way first as traffic climbs a fixed set of rungs — a
 * stress sweep over ONE design's own solves, not a counterfactual design.
 *
 * `solve()` is pure, so a rung is a second call rather than a second engine.
 * Nothing here builds or mutates a `Design`; every function takes solves
 * already produced elsewhere (`components/canvas/headroom.tsx` is the
 * one caller) and asks what they have in common.
 */

/**
 * The traffic levels the sweep actually solves.
 *
 * Every rung is solved, and only rungs are ever reported — a tool that says
 * "gives way at 4×" when it checked 2× and 4× is claiming a precision it does
 * not have. That is why this is not powers of two: doubling makes every answer
 * a factor-of-two interval, and "somewhere between 2× and 4×" is not the
 * ordering the question asks for.
 *
 * Bounded by the traffic slider's own maximum, so every answer is somewhere the
 * user can actually go and check.
 */
export const TRAFFIC_LADDER: readonly number[] = [1, 1.5, 2, 3, 4, 6, 8, 12, 16];

/** `idle` is a node nothing reaches, not a node coping. Neither is a problem. */
const COPING: readonly NodeStatus[] = ["idle", "healthy"];

export interface BreakingPoint {
  nodeId: string;
  /** The first rung at which it stopped coping. Always a rung that was solved. */
  atTrafficFactor: number;
  /** What it became there. */
  status: NodeStatus;
  /** How full it was at that rung — the tie-break, and worth showing. */
  utilisation: number;
}

/**
 * Which node gives way first, and at what traffic — an ordering, not a table.
 *
 * Nodes that cope all the way up the ladder are omitted rather than listed as
 * fine. The board already shows what is happening now; the only thing this adds
 * is what happens next, and padding it with everything that does not break
 * would bury the one line worth reading.
 *
 * **Ties break on utilisation, not on design order**, and that matters more than
 * it sounds. Backpressure means a service and the store it calls routinely give
 * way on the same rung — the store fills, its latency rises, and the caller's
 * concurrency runs out behind it. Ordered by position in the document, the
 * caller can come first, which reads as "the app server is the bottleneck" when
 * it is the symptom. Fullest-first puts the thing closest to its own ceiling at
 * the top, which is the likelier cause.
 */
export const breakingPoints = (
  sweep: readonly { trafficFactor: number; solution: SolveResult }[],
): BreakingPoint[] => {
  const rungs = [...sweep].sort((left, right) => left.trafficFactor - right.trafficFactor);
  const nodeIds = Object.keys(rungs[0]?.solution.nodes ?? {});

  return nodeIds
    .flatMap((nodeId): BreakingPoint[] => {
      const broke = rungs.find((rung) => {
        const status = rung.solution.nodes[nodeId]?.status;
        return status !== undefined && !COPING.includes(status);
      });

      const state = broke?.solution.nodes[nodeId];
      if (!broke || !state) return [];

      return [
        {
          nodeId,
          atTrafficFactor: broke.trafficFactor,
          status: state.status,
          utilisation: state.utilisation,
        },
      ];
    })
    .sort(
      (left, right) =>
        left.atTrafficFactor - right.atTrafficFactor || right.utilisation - left.utilisation,
    );
};

/** A solve's input with the slider left out: the ladder supplies its own. */
export type LadderInput = Omit<SolveInput, "trafficFactor">;

/**
 * `breakingPoints` over every rung of `TRAFFIC_LADDER`, solved here. The one
 * function both the main thread and the solve worker run for a ladder, so the
 * two cannot answer differently.
 */
export const breakingPointsAlongLadder = (
  input: LadderInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): BreakingPoint[] =>
  breakingPoints(
    TRAFFIC_LADDER.map((trafficFactor) => ({
      trafficFactor,
      solution: solve({ ...input, trafficFactor }, { components }),
    })),
  );
