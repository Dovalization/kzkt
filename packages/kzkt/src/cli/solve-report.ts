import type { Design, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Finding, NodeState, SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * A solved design as text for a person at a terminal: the figures the board
 * shows, and what qualifies them.
 *
 * **Not an interface.** A program reads `kzkt check --format sarif`. This text
 * may change between versions, which is why there is no `--json`: a shape of
 * our own would be API the day it shipped (Phase 23).
 */

/** What one node's settings rest on, in the inspector's words. */
type InputSource = "measured" | "derived" | "assumed" | "stated" | "default";

const SOURCE_ORDER: readonly InputSource[] = [
  "measured",
  "derived",
  "assumed",
  "stated",
  "default",
];

/** The settled outcomes come first: a figure from an arbitrary round is not an answer. */
const UNSETTLED_FINDINGS = new Set([
  "solve.did-not-converge",
  "solve.oscillates",
  "solve.still-settling",
]);

export interface SolvedDesign {
  path: string;
  design: Design;
  workload: WorkloadInput;
  solution: SolveResult;
}

const duration = (milliseconds: number): string => {
  if (!Number.isFinite(milliseconds)) return "unbounded";
  if (milliseconds >= 600_000) return `${(milliseconds / 60_000).toFixed(1)} min`;
  if (milliseconds >= 10_000) return `${(milliseconds / 1000).toFixed(1)} s`;
  if (milliseconds >= 100) return `${milliseconds.toFixed(0)} ms`;
  if (milliseconds >= 10) return `${milliseconds.toFixed(1)} ms`;
  return `${milliseconds.toFixed(2)} ms`;
};

/** Whole above a hundred, and as a power of ten where whole would run on for twenty digits. */
const rate = (rps: number): string => {
  if (rps >= 10_000_000) return rps.toPrecision(3);
  return rps >= 100 ? rps.toFixed(0) : rps.toFixed(1);
};

const percent = (fraction: number, digits: number): string =>
  `${(fraction * 100).toFixed(digits)}%`;

/** How many of a node's number settings come from each source. */
const inputSources = (node: NodeInstance, component: ComponentDefinition | undefined): string => {
  if (component === undefined) return "unknown component";

  const counts = new Map<InputSource, number>();
  component.params
    .filter((param) => param.kind === "number")
    .forEach((param) => {
      const source: InputSource =
        node.provenance?.[param.key]?.source ??
        (node.params?.[param.key] === undefined ? "default" : "stated");
      counts.set(source, (counts.get(source) ?? 0) + 1);
    });

  const named = SOURCE_ORDER.flatMap((source) => {
    const count = counts.get(source);
    return count === undefined ? [] : [`${count.toString()} ${source}`];
  });
  return named.length === 0 ? "—" : named.join(", ");
};

const nodeRow = (
  node: NodeInstance,
  state: NodeState | undefined,
  component: ComponentDefinition | undefined,
  isSettled: boolean,
): string[] => {
  const name = node.label === undefined ? node.id : `${node.id} (${node.label})`;
  if (state === undefined) return [name, "not solved", "", "", "", "", "", "", ""];

  const isClient = component?.archetype === "client";
  return [
    name,
    // A status from an arbitrary round reads as a verdict. The figures stay, under the warning.
    isSettled ? state.status : "—",
    isClient ? "—" : percent(state.utilisation, 0),
    rate(state.servedRps),
    rate(state.offeredRps),
    duration(state.latencyP50Ms),
    duration(state.latencyMs),
    percent(state.errorRate, 2),
    inputSources(node, component),
  ];
};

const HEADER = ["Node", "Status", "Usage", "Served", "Offered", "p50", "p99", "Errors", "Inputs"];
/** Text columns align left, figures right. */
const RIGHT_ALIGNED = new Set([2, 3, 4, 5, 6, 7]);

const table = (rows: readonly string[][]): string => {
  const widths = HEADER.map((_, column) =>
    Math.max(...rows.map((row) => (row[column] ?? "").length)),
  );
  return rows
    .map((row) =>
      row
        .map((cell, column) =>
          RIGHT_ALIGNED.has(column)
            ? cell.padStart(widths[column] ?? 0)
            : cell.padEnd(widths[column] ?? 0),
        )
        .join("  ")
        .trimEnd(),
    )
    .map((line) => `  ${line}`)
    .join("\n");
};

const trafficLine = (workload: WorkloadInput): string => {
  const segments = workload.segments.map((segment) =>
    "share" in segment.rate
      ? `${segment.label} ${percent(segment.rate.share, 0)}`
      : `${segment.label} ${rate(segment.rate.rps)} rps`,
  );
  return `Traffic: ${rate(workload.rps)} rps, as the workload declares it (${segments.join(", ")}).`;
};

const outcomeLine = (solution: SolveResult): string => {
  const rounds = `${solution.iterations.toString()} ${solution.iterations === 1 ? "round" : "rounds"}`;
  return solution.outcome === "settled"
    ? `Settled after ${rounds}.`
    : `NOT SETTLED (${solution.outcome} after ${rounds}). The figures below are from the last round and are not an answer.`;
};

const findingLines = (findings: readonly Finding[]): string[] =>
  findings.map((finding) => `  ${finding.severity}  ${finding.message} (${finding.ruleId})`);

export const formatSolvedDesign = (
  solved: SolvedDesign,
  components: ReadonlyMap<string, ComponentDefinition>,
): string => {
  const { design, workload, solution } = solved;
  const solverFindings = solution.findings.filter((finding) => finding.ruleId.startsWith("solve."));
  const unsettled = solverFindings.filter((finding) => UNSETTLED_FINDINGS.has(finding.ruleId));
  const others = solverFindings.filter((finding) => !UNSETTLED_FINDINGS.has(finding.ruleId));

  const rows = [
    HEADER,
    ...design.nodes.map((node) =>
      nodeRow(
        node,
        solution.nodes[node.id],
        components.get(node.component),
        solution.outcome === "settled",
      ),
    ),
  ];
  const { system } = solution;

  return [
    `${solved.path} — ${design.title}`,
    trafficLine(workload),
    outcomeLine(solution),
    ...findingLines(unsettled),
    "",
    table(rows),
    "",
    `System: served ${rate(system.totalRps)} rps, p50 ${duration(system.p50)}, p99 ${duration(system.p99)}, errors ${percent(system.errorRate, 2)}, availability ${percent(system.availability, 3)}, cost ${system.costUnits.toFixed(1)} units.`,
    ...(others.length === 0 ? [] : ["", "The solver also says:", ...findingLines(others)]),
    "",
  ].join("\n");
};

/**
 * Said once per run rather than per design: what "default" means, which is the
 * difference between a figure that sizes and one that reasons.
 */
export const INPUTS_NOTE =
  "Inputs counts where each node's number settings come from. A default is the registry's figure for a generic component: state or measure it before you size with it.";
