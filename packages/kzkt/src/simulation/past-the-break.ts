import { FAILING_ERROR_SHARE } from "./node-status";

import type { Edge } from "kzkt/design/design";
import type { LoadStatus } from "kzkt/primitives";
import type { EdgeState, Finding, NodeState } from "kzkt/simulation/output";

/** A node in one of these refuses calls, so its own figures and the rate it passes on are a model's guess. */
const REFUSING_STATUSES: readonly LoadStatus[] = ["saturated", "shedding", "limited"];

/** The issues of a solve that found no final value, where no figure of the design is exact. */
const NO_FINAL_VALUE_RULE_IDS: readonly string[] = ["solve.oscillates", "solve.did-not-converge"];

/** From this, the retries on an edge add as many calls as the failing limit. */
const RETRIED_AMPLIFICATION = 1 + FAILING_ERROR_SHARE;

/**
 * Retries into a node past the break feed its own load back to it, so the rate on the call is a
 * guess. Retries into a node with room are a rate that the model gives well.
 */
const isRetriedIntoPastBreak = (
  edge: Edge,
  edges: PastBreakInput["edges"],
  nodeIds: ReadonlySet<string>,
): boolean =>
  nodeIds.has(edge.to.nodeId) && (edges[edge.id]?.amplification ?? 1) >= RETRIED_AMPLIFICATION;

export interface PastBreakInput {
  nodes: Readonly<Record<string, NodeState>>;
  edges: Readonly<Record<string, EdgeState>>;
  designEdges: readonly Edge[];
  /** The nodes where traffic enters, whose latency and errors the top bar shows. */
  entryNodeIds: readonly string[];
  findings: readonly Finding[];
}

/** Which figures are past the break: rounded and marked with ≈ on every surface. */
export interface PastBreak {
  /** Latency and errors. */
  nodeIds: ReadonlySet<string>;
  /** The requests per second that reach the node, which retries or refusals feed. */
  rateNodeIds: ReadonlySet<string>;
  edgeIds: ReadonlySet<string>;
  rateEdgeIds: ReadonlySet<string>;
  /** The latency and the errors on the top bar. */
  isSystemPastBreak: boolean;
}

const isRefusing = (state: NodeState | undefined): boolean =>
  state !== undefined && REFUSING_STATUSES.includes(state.loadStatus);

/** Adds each id that `reaches` says is reached from the set, until nothing changes. */
const findClosure = (
  seedIds: ReadonlySet<string>,
  reaches: (reachedIds: ReadonlySet<string>) => readonly string[],
): ReadonlySet<string> => {
  const reached = reaches(seedIds).filter((id) => !seedIds.has(id));
  return reached.length === 0 ? seedIds : findClosure(new Set([...seedIds, ...reached]), reaches);
};

const findPastBreakNodeIds = ({ nodes, designEdges }: PastBreakInput): ReadonlySet<string> => {
  const seedIds = new Set(
    Object.entries(nodes)
      .filter(
        ([, state]) =>
          isRefusing(state) || state.status === "failing" || state.status === "unconverged",
      )
      .map(([nodeId]) => nodeId),
  );
  const syncEdges = designEdges.filter((edge) => edge.mode === "sync");
  return findClosure(seedIds, (pastIds) =>
    syncEdges.filter((edge) => pastIds.has(edge.to.nodeId)).map((edge) => edge.from.nodeId),
  );
};

const findRateNodeIds = (
  { nodes, edges, designEdges }: PastBreakInput,
  nodeIds: ReadonlySet<string>,
): ReadonlySet<string> => {
  const seedIds = new Set(
    designEdges
      .filter(
        (edge) =>
          isRetriedIntoPastBreak(edge, edges, nodeIds) || isRefusing(nodes[edge.from.nodeId]),
      )
      .map((edge) => edge.to.nodeId),
  );
  const refusingIds = Object.keys(nodes).filter((nodeId) => isRefusing(nodes[nodeId]));
  return findClosure(new Set([...seedIds, ...refusingIds]), (rateIds) =>
    designEdges.filter((edge) => rateIds.has(edge.from.nodeId)).map((edge) => edge.to.nodeId),
  );
};

/**
 * Which figures of a solve are past the break. A node is past it where it refuses calls, fails, or
 * never settles, and where it waits on such a node through a sync call. A solve with no final value
 * puts every figure past it.
 */
export const findPastBreak = (input: PastBreakInput): PastBreak => {
  const { nodes, edges, designEdges, entryNodeIds, findings } = input;
  const hasNoFinalValue = findings.some((finding) =>
    NO_FINAL_VALUE_RULE_IDS.includes(finding.ruleId),
  );
  if (hasNoFinalValue) {
    const allNodeIds = new Set(Object.keys(nodes));
    const allEdgeIds = new Set(Object.keys(edges));
    return {
      nodeIds: allNodeIds,
      rateNodeIds: allNodeIds,
      edgeIds: allEdgeIds,
      rateEdgeIds: allEdgeIds,
      isSystemPastBreak: true,
    };
  }

  const nodeIds = findPastBreakNodeIds(input);
  const rateNodeIds = findRateNodeIds(input, nodeIds);
  const edgeIds = new Set(
    designEdges
      .filter(
        (edge) =>
          nodeIds.has(edge.to.nodeId) || (edges[edge.id]?.errorRate ?? 0) >= FAILING_ERROR_SHARE,
      )
      .map((edge) => edge.id),
  );
  const rateEdgeIds = new Set(
    designEdges
      .filter(
        (edge) =>
          isRetriedIntoPastBreak(edge, edges, nodeIds) ||
          rateNodeIds.has(edge.from.nodeId) ||
          isRefusing(nodes[edge.from.nodeId]),
      )
      .map((edge) => edge.id),
  );
  return {
    nodeIds,
    rateNodeIds,
    edgeIds,
    rateEdgeIds,
    isSystemPastBreak: entryNodeIds.some((nodeId) => nodeIds.has(nodeId)),
  };
};

/** Drops the noise that a subtraction from 1 leaves in a decimal figure. */
const toCleanDecimal = (value: number): number => Number(value.toPrecision(12));

/** `toPrecision` rounds the same way in every engine, which `Math.log10` and `**` do not. */
const toSignificantDigits = (value: number, digitCount: number): number =>
  Number(value.toPrecision(digitCount));

/**
 * The steps of a figure past the break, so that the mark adds at most 12.5% to its error: steps of 1
 * in the second digit from 1 to 1.9 (≈140), steps of 5 in the second digit from 2 to 4.9 (≈250),
 * and one digit from 5 to 9 (≈800).
 */
const toBreakDigits = (value: number): number => {
  const [mantissaText = "", exponentText = ""] = value.toExponential().split("e");
  const leadingDigit = mantissaText.charAt(0);
  if (leadingDigit === "1") return toSignificantDigits(value, 2);
  if (leadingDigit >= "5") return toSignificantDigits(value, 1);

  const halfStepMantissa = Math.round(Number(mantissaText) * 2) / 2;
  return Number(`${String(halfStepMantissa)}e${exponentText}`);
};

/**
 * The rate on a meter past the break, to two digits. The meter sets it over the capacity, beside the
 * utilisation, and a coarser step would make the three disagree.
 */
export const toMeterFigure = (value: number): number =>
  value > 0 && Number.isFinite(value) ? toSignificantDigits(value, 2) : value;

/** A latency or a rate past the break, as `toBreakDigits` gives it: 792 is 800, 246 is 250. */
export const toPastBreakFigure = (value: number): number =>
  value > 0 && Number.isFinite(value) ? toBreakDigits(value) : value;

/**
 * An error share past the break. The smaller side, failed or answered, is rounded, so 0.95 stays 0.95
 * and neither side rounds to nothing while some requests are on it.
 */
export const toPastBreakShare = (share: number): number => {
  if (!(share > 0) || share >= 1) return share;

  return share <= 0.5 ? toBreakDigits(share) : toCleanDecimal(1 - toBreakDigits(1 - share));
};
