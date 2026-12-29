import { formatTrafficFactor } from "kzkt/simulation/figure-format";
import { findFirstBreak, type FirstBreak, getFirstBreakReach } from "kzkt/simulation/first-break";
import { solveWithRetryStorm } from "kzkt/simulation/solver";
import { readLadder, TRAFFIC_LADDER } from "kzkt/simulation/traffic-sweep";

import { buildNodeNames, type SolvedDesign } from "./solve-report";

import type { ComponentDefinition } from "kzkt/registry/component";

/** The sign before a factor that the ladder found to its step. */
export const ABOUT_SIGN = "≈";

/** How many nodes the line names before it says how many more there are, as a pin of the board. */
const NAMED_LIMIT = 2;

const formatNames = (names: readonly string[]): string => {
  const rest = names.length - NAMED_LIMIT;
  const shown = rest > 0 ? [...names.slice(0, NAMED_LIMIT), `${rest.toString()} more`] : names;
  return new Intl.ListFormat("en-GB", { type: "conjunction" }).format(shown);
};

/** The words for where the design first gives way. `names` follows `firstBreak.nodeIds`. */
export const formatFirstBreak = (
  firstBreak: FirstBreak | undefined,
  names: readonly string[],
): string => {
  if (firstBreak === undefined) {
    const ceiling = formatTrafficFactor(TRAFFIC_LADDER.at(-1) ?? 1);
    return `No limit up to ${ceiling} the traffic`;
  }
  const verb = names.length === 1 ? "breaks" : "break";
  if (firstBreak.atTrafficFactor <= 1)
    return `${formatNames(names)} already ${verb} at this traffic`;
  return `${formatNames(names)} ${verb} at ${ABOUT_SIGN}${formatTrafficFactor(firstBreak.atTrafficFactor)} the traffic`;
};

/**
 * The line of `solve` about more traffic, read from the same ladder as the pins of the board.
 * Nothing where the solve did not converge, or where no traffic reaches a node.
 */
export const readBreakLine = (
  { design, workload, solution }: SolvedDesign,
  components: ReadonlyMap<string, ComponentDefinition>,
  registryVersion: string,
): string | undefined => {
  const isReached = design.nodes.some(
    (node) =>
      components.get(node.componentId)?.archetype !== "client" &&
      (solution.nodes[node.id]?.offeredRps ?? 0) > 0,
  );
  if (solution.status !== "converged" || !isReached) return undefined;

  const input = { design, workload, registryVersion };
  const { points } = readLadder(input, components);
  const [first] = points;
  const firstBreak =
    first &&
    findFirstBreak(
      points,
      design,
      solveWithRetryStorm({ ...input, trafficFactor: getFirstBreakReach(first) }, { components }),
    );
  const names = buildNodeNames(design, components);
  return formatFirstBreak(
    firstBreak,
    (firstBreak?.nodeIds ?? []).map((id) => names.get(id) ?? id),
  );
};
