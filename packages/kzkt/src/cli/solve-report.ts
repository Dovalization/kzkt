import { APPROXIMATE_SIGN, formatPastBreakErrorRate } from "kzkt/simulation/figure-format";
import { toPastBreakFigure } from "kzkt/simulation/past-the-break";
import { splitIssue } from "kzkt/simulation/rules/issues-pipeline";
import { STATUS_LABEL } from "kzkt/simulation/status-label";
import { findStormErrors } from "kzkt/simulation/storm-errors";
import { findUnsettledNodes } from "kzkt/simulation/unsettled-nodes";

import { getNodeDisplayName } from "../design/display-name";
import { resolveDesignIgnores } from "./design-ignores";
import {
  type Paint,
  plain,
  SEVERITY_TONE,
  SEVERITY_WORD,
  STATUS_TONE,
  type Tone,
  WIDTH,
  wrap,
} from "./terminal";

import type { Design, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { PastBreakMarks } from "kzkt/simulation/figure-format";
import type { Issue, NodeState, SolveResult } from "kzkt/simulation/output";
import type { Unsettled } from "kzkt/simulation/unsettled-nodes";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * A solved design as text for a person at a terminal: the figures the board
 * shows, laid out the way the board reads, and what qualifies them.
 */

// ── numbers ──

const WHOLE = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Whole and grouped above a hundred, as a power of ten past twenty digits' worth. */
const formatRate = (rps: number): string => {
  if (rps >= 10_000_000) return rps.toPrecision(3);
  return rps >= 100 ? WHOLE.format(rps) : rps.toFixed(1);
};

const formatDuration = (milliseconds: number): string => {
  if (!Number.isFinite(milliseconds)) return "unbounded";
  if (milliseconds >= 600_000) return `${(milliseconds / 60_000).toFixed(1)} min`;
  if (milliseconds >= 10_000) return `${(milliseconds / 1000).toFixed(1)} s`;
  if (milliseconds >= 100) return `${milliseconds.toFixed(0)} ms`;
  if (milliseconds >= 10) return `${milliseconds.toFixed(1)} ms`;
  return `${milliseconds.toFixed(2)} ms`;
};

const formatPct = (fraction: number, digits: number): string =>
  `${(fraction * 100).toFixed(digits)}%`;

/** A duration of a node or the system, rounded and marked where it is past the break. */
const formatDurationOf = (marks: PastBreakMarks, milliseconds: number): string =>
  marks.isPastBreak
    ? `${APPROXIMATE_SIGN}${formatDuration(toPastBreakFigure(milliseconds))}`
    : formatDuration(milliseconds);

/** An error share of a node or the system. No errors and only errors print exactly. */
const formatErrorsOf = (marks: PastBreakMarks, errorRate: number): string => {
  const isEstimate = marks.isPastBreak === true && errorRate > 0 && errorRate < 1;
  return isEstimate ? formatPastBreakErrorRate(errorRate) : formatPct(errorRate, 2);
};

/** The errors of the system. In a retry storm, they are those of the storm, and of the calm start. */
const formatSystemErrors = (solution: SolveResult): string => {
  const stormErrors = findStormErrors(solution);
  if (stormErrors === undefined) {
    return formatErrorsOf(solution.system, solution.system.errorRate);
  }
  const { inStorm, beforeStorm } = stormErrors;
  const before = beforeStorm === undefined ? "" : `, ${beforeStorm} before it`;
  return `${inStorm} in a retry storm${before}`;
};

/** A rate of a node, rounded and marked where retries or refusals feed it. */
const formatRateOf = (marks: PastBreakMarks, rps: number): string =>
  marks.isRatePastBreak
    ? `${APPROXIMATE_SIGN}${formatRate(toPastBreakFigure(rps))}`
    : formatRate(rps);

const PAST_BREAK_NOTE =
  "≈ marks a figure past the break. Refusals and retries feed it, so it is rounded.";

const BAR_CELLS = 6;
const PARTIAL_BLOCKS = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"];

/** The board's meter in eighths of a cell, full at capacity and no further. */
const formatBar = (utilisation: number): string => {
  const eighths = Math.round(Math.min(Math.max(utilisation, 0), 1) * BAR_CELLS * 8);
  const shown = utilisation > 0 && eighths === 0 ? 1 : eighths;
  return `${"█".repeat(Math.floor(shown / 8))}${PARTIAL_BLOCKS[shown % 8] ?? ""}`.padEnd(BAR_CELLS);
};

// ── inputs ──

/** What one node's settings rest on, in the inspector's words. */
type InputSource = "measured" | "derived" | "assumed" | "stated" | "default";

const SOURCE_ORDER: readonly InputSource[] = [
  "measured",
  "derived",
  "assumed",
  "stated",
  "default",
];

/** The words of a source on a line, where the key in a file would read as the other one. */
const SOURCE_WORDS: Record<InputSource, string> = {
  measured: "measured",
  derived: "derived",
  assumed: "inferred by the import",
  stated: "set by you",
  default: "registry default",
};

/** How many of a node's number settings come from each source. */
const countInputs = (
  node: NodeInstance,
  component: ComponentDefinition,
): ReadonlyMap<InputSource, number> => {
  const counts = new Map<InputSource, number>();
  component.params
    .filter((param) => param.kind === "number")
    .forEach((param) => {
      const source: InputSource =
        node.provenance?.[param.key]?.source ??
        (node.params?.[param.key] === undefined ? "default" : "stated");
      counts.set(source, (counts.get(source) ?? 0) + 1);
    });
  return counts;
};

/** The settings a node does not take from the registry, as "1 measured, 1 set by you". */
const formatNamedInputs = (counts: ReadonlyMap<InputSource, number>): string =>
  SOURCE_ORDER.filter((source) => source !== "default")
    .flatMap((source) => {
      const count = counts.get(source);
      return count === undefined ? [] : [`${count.toString()} ${SOURCE_WORDS[source]}`];
    })
    .join(", ");

// ── rows ──

/** One node's row, as the strings it prints. */
export interface NodeRow {
  id: string;
  /** The board's name for the node: its label, or what it is where it has none. */
  name: string;
  /** The id, cut where the design minted it, as long as no two rows share one. */
  shortId: string;
  status: string;
  utilisation: number | undefined;
  served: string;
  p99: string;
  errors: string;
  /** The settings that are not registry defaults, as "1 measured, 1 set by you". Empty for none. */
  inputs: string;
  defaultInputs: number;
  tone: Tone | undefined;
}

/**
 * Nodes in the order traffic meets them: from where each request type enters,
 * down the calls, as the board reads left to right. A node no traffic reaches
 * follows, in the order of the file.
 */
const listInFlowOrder = (design: Design, workload: WorkloadInput): NodeInstance[] => {
  const byId = new Map(design.nodes.map((node) => [node.id, node]));
  const callees = new Map<string, string[]>();
  design.edges.forEach((edge) => {
    callees.set(edge.from.nodeId, [...(callees.get(edge.from.nodeId) ?? []), edge.to.nodeId]);
  });

  const entries = [
    ...new Set(workload.requestClasses.map((requestClass) => requestClass.entryNodeId)),
  ];
  const reached: string[] = [];
  const queue = entries.filter((id) => byId.has(id));
  while (queue.length > 0) {
    const id = queue.shift();
    if (id === undefined || reached.includes(id)) continue;
    reached.push(id);
    queue.push(...(callees.get(id) ?? []).filter((callee) => byId.has(callee)));
  }

  return [
    ...reached.flatMap((id) => byId.get(id) ?? []),
    ...design.nodes.filter((node) => !reached.includes(node.id)),
  ];
};

/** The form of an id that a design mints for a node, and that nobody reads. */
const MINTED_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORTEST_ID = 7;

/** Each minted id cut to the shortest length, from seven, at which no two are the same. */
const buildShortIds = (ids: readonly string[]): ReadonlyMap<string, string> => {
  const minted = ids.filter((id) => MINTED_ID.test(id));
  const lengths = Array.from({ length: 36 - SHORTEST_ID }, (_, index) => SHORTEST_ID + index);
  const length =
    lengths.find((each) => new Set(minted.map((id) => id.slice(0, each))).size === minted.length) ??
    36;
  return new Map(ids.map((id) => [id, MINTED_ID.test(id) ? id.slice(0, length) : id]));
};

interface RowNames {
  name: string;
  shortId: string;
}

const buildNodeRow = (
  node: NodeInstance,
  { name, shortId }: RowNames,
  state: NodeState | undefined,
  component: ComponentDefinition | undefined,
  unsettled: Unsettled | undefined,
): NodeRow => {
  const counts =
    component === undefined ? new Map<InputSource, number>() : countInputs(node, component);
  const inputs = component === undefined ? "an unknown component" : formatNamedInputs(counts);
  const defaultInputs = counts.get("default") ?? 0;
  if (state === undefined) {
    return {
      id: node.id,
      name,
      shortId,
      status: "not solved",
      utilisation: undefined,
      served: "",
      p99: "",
      errors: "",
      inputs,
      defaultInputs,
      tone: undefined,
    };
  }

  const served = formatRateOf(state, state.throughputRps);
  const offered = formatRateOf(state, state.offeredRps);
  // The board blanks the same figures on the same nodes: on a loop that never settles, or waiting on one.
  const hasEndValues = unsettled === undefined;
  return {
    id: node.id,
    name,
    shortId,
    status: STATUS_LABEL[state.status],
    utilisation: component?.archetype === "client" || !hasEndValues ? undefined : state.utilisation,
    // Only a node that turned traffic away says how much it was offered.
    served: served === offered ? served : `${served} of ${offered}`,
    p99: hasEndValues ? formatDurationOf(state, state.latencyP99Ms) : "—",
    errors: formatErrorsOf(state, state.errorRate),
    inputs,
    defaultInputs,
    tone: STATUS_TONE[state.status],
  };
};

const hasPastBreak = (solution: SolveResult): boolean =>
  solution.system.isPastBreak === true ||
  Object.values(solution.nodes).some((state) => state.isPastBreak || state.isRatePastBreak);

export interface SolvedDesign {
  path: string;
  design: Design;
  workload: WorkloadInput;
  solution: SolveResult;
}

export const buildNodeRows = (
  solved: SolvedDesign,
  components: ReadonlyMap<string, ComponentDefinition>,
): NodeRow[] => {
  const shortIds = buildShortIds(solved.design.nodes.map((node) => node.id));
  const unsettledNodes = findUnsettledNodes(solved.design.edges, solved.solution.issues);
  return listInFlowOrder(solved.design, solved.workload).map((node) =>
    buildNodeRow(
      node,
      {
        name: getNodeDisplayName(node.id, solved.design, components),
        shortId: shortIds.get(node.id) ?? node.id,
      },
      solved.solution.nodes[node.id],
      components.get(node.componentId),
      unsettledNodes.get(node.id),
    ),
  );
};

type NamedRow = Pick<NodeRow, "id" | "name" | "shortId">;

/** A node by its name, and by its short id too where another node has the same name. */
const formatNodeName = (row: NamedRow, rows: readonly NamedRow[], detail?: string): string => {
  const isNameShared = rows.some((other) => other.id !== row.id && other.name === row.name);
  const details = [
    ...(isNameShared ? [row.shortId] : []),
    ...(detail === undefined ? [] : [detail]),
  ];
  return details.length === 0 ? row.name : `${row.name} (${details.join(", ")})`;
};

/**
 * Each node by the name that the board gives it, and by its short id too where another node has
 * the same name.
 */
export const buildNodeNames = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): ReadonlyMap<string, string> => {
  const shortIds = buildShortIds(design.nodes.map((node) => node.id));
  const rows = design.nodes.map((node) => ({
    id: node.id,
    name: getNodeDisplayName(node.id, design, components),
    shortId: shortIds.get(node.id) ?? node.id,
  }));
  return new Map(rows.map((row) => [row.id, formatNodeName(row, rows)]));
};

// ── the table ──

interface Cell {
  text: string;
  tone?: Tone | undefined;
}

interface Column {
  heading: string;
  isRightAligned: boolean;
  cell: (row: NodeRow) => Cell;
}

/** Never "0%" beside a bar that shows some load. */
const formatUtilisationPct = (utilisation: number): string =>
  utilisation > 0 && utilisation < 0.005 ? "<1%" : formatPct(utilisation, 0);

const buildUtilisationCell = (row: NodeRow): Cell =>
  row.utilisation === undefined
    ? { text: "" }
    : {
        text: `${formatBar(row.utilisation)} ${formatUtilisationPct(row.utilisation).padStart(4)}`,
        tone: row.tone,
      };

const COLUMNS: readonly Column[] = [
  { heading: "Node", isRightAligned: false, cell: (row) => ({ text: row.name }) },
  { heading: "Id", isRightAligned: false, cell: (row) => ({ text: row.shortId, tone: "dim" }) },
  {
    heading: "Status",
    isRightAligned: false,
    cell: (row) => ({ text: row.status, tone: row.tone }),
  },
  { heading: "Utilisation", isRightAligned: false, cell: buildUtilisationCell },
  { heading: "Throughput", isRightAligned: true, cell: (row) => ({ text: row.served }) },
  { heading: "p99", isRightAligned: true, cell: (row) => ({ text: row.p99 }) },
  { heading: "Errors", isRightAligned: true, cell: (row) => ({ text: row.errors }) },
];

const NAME_COLUMN = COLUMNS.findIndex((column) => column.heading === "Node");
const SHORTEST_NAME = 8;

/** A name cut to fit, so that a long one does not push the table past the width. */
const formatShortened = (text: string, width: number): string =>
  text.length <= width ? text : `${text.slice(0, width - 1)}…`;

/** Padded on the plain text, then painted, so a colour never moves a column. */
const formatTable = (rows: readonly NodeRow[], paint: Paint): string => {
  const fullCells = rows.map((row) => COLUMNS.map((column) => column.cell(row)));
  const fullWidths = COLUMNS.map((column, index) =>
    Math.max(column.heading.length, ...fullCells.map((row) => row[index]?.text.length ?? 0)),
  );
  const tableWidth = 2 + fullWidths.reduce((sum, width) => sum + width + 2, -2);
  const nameWidth = Math.max(
    SHORTEST_NAME,
    (fullWidths[NAME_COLUMN] ?? 0) - Math.max(0, tableWidth - WIDTH),
  );

  const cells = fullCells.map((row) =>
    row.map((cell, index) =>
      index === NAME_COLUMN ? { ...cell, text: formatShortened(cell.text, nameWidth) } : cell,
    ),
  );
  const widths = fullWidths.map((width, index) =>
    index === NAME_COLUMN ? Math.min(width, nameWidth) : width,
  );

  const formatRow = (row: readonly Cell[]): string =>
    `  ${row
      .map((cell, index) => {
        const width = widths[index] ?? 0;
        const padded = COLUMNS[index]?.isRightAligned
          ? cell.text.padStart(width)
          : cell.text.padEnd(width);
        return cell.tone === undefined ? padded : paint(padded, cell.tone);
      })
      .join("  ")}`.trimEnd();

  const heading = paint(
    formatRow(COLUMNS.map((column) => ({ text: column.heading }))).trimEnd(),
    "bold",
  );
  return [heading, ...cells.map(formatRow)].join("\n");
};

// ── the report ──

/**
 * The issues about a solve that did not converge come first: a figure from an
 * arbitrary iteration is not an answer.
 */
const UNSETTLED_ISSUES = new Set([
  "solve.did-not-converge",
  "solve.oscillates",
  "solve.still-converging",
]);

const formatIssueLines = (issues: readonly Issue[], paint: Paint): string[] =>
  issues.map((issue) =>
    wrap(
      `${paint(SEVERITY_WORD[issue.severity], SEVERITY_TONE[issue.severity])}  ${issue.message} ${paint(`(${issue.ruleId})`, "dim")}`,
      "  ",
      " ".repeat(2 + SEVERITY_WORD[issue.severity].length + 2),
    ),
  );

const formatIterations = (solution: SolveResult): string =>
  `${solution.iterations.toString()} ${solution.iterations === 1 ? "iteration" : "iterations"}`;

const LABEL_WIDTH = 12;

/** One labelled figure of the system block, wrapped under its value. */
const formatFigure = (label: string, value: string): string =>
  wrap(value, `  ${label.padEnd(LABEL_WIDTH)}`, " ".repeat(2 + LABEL_WIDTH));

const formatTrafficIn = (workload: WorkloadInput): string => {
  const requestClasses = workload.requestClasses.map((requestClass) =>
    "share" in requestClass.traffic
      ? `${requestClass.label} ${formatPct(requestClass.traffic.share, 0)}`
      : `${requestClass.label} ${formatRate(requestClass.traffic.rps)} rps`,
  );
  return `${formatRate(workload.rps)} rps (${requestClasses.join(", ")})`;
};

const formatList = (items: readonly string[]): string =>
  items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1) ?? ""}`;

/**
 * What the figures rest on, once per design: the nodes with a setting that is
 * not a registry default, and what a default is worth.
 */
const formatInputsLine = (rows: readonly NodeRow[]): string => {
  const exceptions = rows
    .filter((row) => row.inputs !== "")
    .map((row) => formatNodeName(row, rows, row.inputs));
  const hasDefaults = rows.some((row) => row.defaultInputs > 0);
  const advice = "State or measure one before you size with it.";

  if (exceptions.length === 0) {
    return hasDefaults
      ? `Inputs: every number setting is a registry default. ${advice}`
      : "Inputs: this design sets no number.";
  }
  if (!hasDefaults) return `Inputs: no number setting is a registry default.`;
  return `Inputs: every number setting is a registry default, except on ${formatList(exceptions)}. ${advice}`;
};

/** The node using the most of its capacity, or nothing when no node carries load. */
const formatBusiestNode = (rows: readonly NodeRow[]): string | undefined => {
  const busiest = rows
    .filter((row) => row.utilisation !== undefined && row.utilisation > 0)
    .reduce<NodeRow | undefined>(
      (most, row) =>
        most === undefined || (row.utilisation ?? 0) > (most.utilisation ?? 0) ? row : most,
      undefined,
    );
  if (busiest === undefined) return undefined;
  return `${formatNodeName(busiest, rows)}, at ${formatPct(busiest.utilisation ?? 0, 0)} of capacity`;
};

export const formatSolvedDesign = (
  solved: SolvedDesign,
  components: ReadonlyMap<string, ComponentDefinition>,
  paint: Paint = plain,
  breakLine?: string,
): string => {
  const { design, workload, solution } = solved;
  const isConverged = solution.status === "converged";
  const { entries } = resolveDesignIgnores(design.ignore);
  const solverIssues = solution.issues
    .filter((issue) => issue.ruleId.startsWith("solve."))
    .flatMap((issue) => splitIssue(issue, entries).counted ?? []);
  const unsettled = solverIssues.filter((issue) => UNSETTLED_ISSUES.has(issue.ruleId));
  const others = solverIssues.filter((issue) => !UNSETTLED_ISSUES.has(issue.ruleId));
  const rows = buildNodeRows(solved, components);
  const { system } = solution;
  const busiest = formatBusiestNode(rows);

  return [
    paint(solved.path, "dim"),
    paint(design.title, "bold"),
    "",
    // Before any figure: some of what follows has no end value.
    ...(isConverged
      ? []
      : [
          paint(
            wrap(
              `NOT CONVERGED (${solution.status} after ${formatIterations(solution)}). A node on the loop, or waiting on it, shows — where a figure has no end value.`,
              "",
            ),
            "red",
          ),
          ...formatIssueLines(unsettled, paint),
          "",
        ]),
    formatFigure("Traffic in", formatTrafficIn(workload)),
    // Traffic in is an input, so it holds whether or not the solve converged. These do not.
    formatFigure("Throughput", isConverged ? `${formatRate(system.totalRps)} rps` : "—"),
    formatFigure("p50", isConverged ? formatDurationOf(system, system.p50) : "—"),
    formatFigure("p99", isConverged ? formatDurationOf(system, system.p99) : "—"),
    formatFigure("Errors", isConverged ? formatSystemErrors(solution) : "—"),
    formatFigure("Cost", isConverged ? `${system.costUnits.toFixed(1)} units` : "—"),
    isConverged
      ? formatFigure("Converged", `after ${formatIterations(solution)}`)
      : paint(
          formatFigure("Converged", `no (${solution.status} after ${formatIterations(solution)})`),
          "red",
        ),
    // A busiest node in an iteration of a solve that did not converge is not an answer either.
    ...(isConverged && busiest !== undefined ? [formatFigure("Busiest", busiest)] : []),
    "",
    ...(breakLine === undefined ? [] : [wrap(breakLine, "  "), ""]),
    formatTable(rows, paint),
    ...(isConverged
      ? []
      : [
          "",
          wrap("Throughput is the last iteration's load. It shows where the load grows.", "  "),
        ]),
    ...(isConverged && hasPastBreak(solution) ? ["", wrap(PAST_BREAK_NOTE, "  ")] : []),
    "",
    paint(wrap(formatInputsLine(rows), "  "), "dim"),
    ...(others.length === 0
      ? []
      : ["", "The solver also says:", ...formatIssueLines(others, paint)]),
    "",
  ].join("\n");
};
