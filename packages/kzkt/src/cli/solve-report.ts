import type { Design, NodeInstance } from "kzkt/design/design";
import type { NodeStatus } from "kzkt/primitives";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Finding, NodeState, SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * A solved design as text for a person at a terminal: the figures the board
 * shows, laid out the way the board reads, and what qualifies them.
 *
 * **Not an interface.** A program reads `kzkt check --format sarif`. This text
 * may change between versions, which is why there is no `--json`: a shape of
 * our own would be API the day it shipped (Phase 23).
 */

// ── colour ──

export type Tone = "bold" | "dim" | "green" | "orange" | "red" | "violet";

/** How a piece of text is painted. Plain everywhere but a terminal. */
export type Paint = (text: string, tone: Tone) => string;

export const plain: Paint = (text) => text;

const ANSI_CODE: Record<Tone, string> = {
  bold: "1",
  dim: "2",
  green: "32",
  orange: "33",
  red: "31",
  violet: "35",
};

export const ansi: Paint = (text, tone) =>
  text === "" ? text : `\u001b[${ANSI_CODE[tone]}m${text}\u001b[0m`;

/** The board's status ramp, in the nearest colours a terminal has. */
const STATUS_TONE: Record<NodeStatus, Tone> = {
  idle: "dim",
  healthy: "green",
  queueing: "orange",
  shedding: "orange",
  saturated: "red",
  down: "violet",
};

const SEVERITY_TONE: Record<Finding["severity"], Tone> = {
  error: "red",
  warn: "orange",
  info: "dim",
};

// ── numbers ──

const WHOLE = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Whole and grouped above a hundred, as a power of ten past twenty digits' worth. */
const rate = (rps: number): string => {
  if (rps >= 10_000_000) return rps.toPrecision(3);
  return rps >= 100 ? WHOLE.format(rps) : rps.toFixed(1);
};

const duration = (milliseconds: number): string => {
  if (!Number.isFinite(milliseconds)) return "unbounded";
  if (milliseconds >= 600_000) return `${(milliseconds / 60_000).toFixed(1)} min`;
  if (milliseconds >= 10_000) return `${(milliseconds / 1000).toFixed(1)} s`;
  if (milliseconds >= 100) return `${milliseconds.toFixed(0)} ms`;
  if (milliseconds >= 10) return `${milliseconds.toFixed(1)} ms`;
  return `${milliseconds.toFixed(2)} ms`;
};

const percent = (fraction: number, digits: number): string =>
  `${(fraction * 100).toFixed(digits)}%`;

const BAR_CELLS = 6;
const PARTIAL_BLOCKS = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"];

/** The board's meter in eighths of a cell, full at capacity and no further. */
const bar = (utilisation: number): string => {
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

/** How many of a node's number settings come from each source. */
const inputCounts = (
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

/** The settings a node does not take from the registry, as "1 measured, 1 stated". */
const namedInputs = (counts: ReadonlyMap<InputSource, number>): string =>
  SOURCE_ORDER.filter((source) => source !== "default")
    .flatMap((source) => {
      const count = counts.get(source);
      return count === undefined ? [] : [`${count.toString()} ${source}`];
    })
    .join(", ");

// ── rows ──

/** One node's row, as the strings it prints. */
export interface NodeRow {
  id: string;
  label: string;
  status: string;
  utilisation: number | undefined;
  served: string;
  p99: string;
  errors: string;
  /** The settings that are not registry defaults, as "1 measured, 1 stated". Empty for none. */
  inputs: string;
  defaultInputs: number;
  tone: Tone | undefined;
}

/**
 * Nodes in the order traffic meets them: from where each request type enters,
 * down the calls, as the board reads left to right. A node no traffic reaches
 * follows, in the order of the file.
 */
const inFlowOrder = (design: Design, workload: WorkloadInput): NodeInstance[] => {
  const byId = new Map(design.nodes.map((node) => [node.id, node]));
  const callees = new Map<string, string[]>();
  design.edges.forEach((edge) => {
    callees.set(edge.from.node, [...(callees.get(edge.from.node) ?? []), edge.to.node]);
  });

  const entries = [...new Set(workload.segments.map((segment) => segment.source))];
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

const nodeRow = (
  node: NodeInstance,
  state: NodeState | undefined,
  component: ComponentDefinition | undefined,
  isSettled: boolean,
): NodeRow => {
  const label = node.label ?? "";
  const counts =
    component === undefined ? new Map<InputSource, number>() : inputCounts(node, component);
  const inputs = component === undefined ? "an unknown component" : namedInputs(counts);
  const defaultInputs = counts.get("default") ?? 0;
  if (state === undefined) {
    return {
      id: node.id,
      label,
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

  const served = rate(state.servedRps);
  const offered = rate(state.offeredRps);
  return {
    id: node.id,
    label,
    // A status from an arbitrary round reads as a verdict. The figures stay, under the warning.
    status: isSettled ? state.status : "—",
    utilisation: component?.archetype === "client" ? undefined : state.utilisation,
    // Only a node that turned traffic away says how much it was offered.
    served: served === offered ? served : `${served} of ${offered}`,
    p99: duration(state.latencyMs),
    errors: percent(state.errorRate, 2),
    inputs,
    defaultInputs,
    tone: isSettled ? STATUS_TONE[state.status] : undefined,
  };
};

export interface SolvedDesign {
  path: string;
  design: Design;
  workload: WorkloadInput;
  solution: SolveResult;
}

export const nodeRows = (
  solved: SolvedDesign,
  components: ReadonlyMap<string, ComponentDefinition>,
): NodeRow[] =>
  inFlowOrder(solved.design, solved.workload).map((node) =>
    nodeRow(
      node,
      solved.solution.nodes[node.id],
      components.get(node.component),
      solved.solution.outcome === "settled",
    ),
  );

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
const usagePercent = (utilisation: number): string =>
  utilisation > 0 && utilisation < 0.005 ? "<1%" : percent(utilisation, 0);

const usageCell = (row: NodeRow): Cell =>
  row.utilisation === undefined
    ? { text: "" }
    : {
        text: `${bar(row.utilisation)} ${usagePercent(row.utilisation).padStart(4)}`,
        tone: row.tone,
      };

const COLUMNS: readonly Column[] = [
  { heading: "Node", isRightAligned: false, cell: (row) => ({ text: row.id }) },
  { heading: "Label", isRightAligned: false, cell: (row) => ({ text: row.label, tone: "dim" }) },
  {
    heading: "Status",
    isRightAligned: false,
    cell: (row) => ({ text: row.status, tone: row.tone }),
  },
  { heading: "Usage", isRightAligned: false, cell: usageCell },
  { heading: "Served", isRightAligned: true, cell: (row) => ({ text: row.served }) },
  { heading: "p99", isRightAligned: true, cell: (row) => ({ text: row.p99 }) },
  { heading: "Errors", isRightAligned: true, cell: (row) => ({ text: row.errors }) },
];

const WIDTH = 80;
const LABEL_COLUMN = COLUMNS.findIndex((column) => column.heading === "Label");
const SHORTEST_LABEL = 8;

/** A label cut to fit, so that a long one does not push the table past the width. */
const shortened = (text: string, width: number): string =>
  text.length <= width ? text : `${text.slice(0, width - 1)}…`;

/** Padded on the plain text, then painted, so a colour never moves a column. */
const table = (rows: readonly NodeRow[], paint: Paint): string => {
  const fullCells = rows.map((row) => COLUMNS.map((column) => column.cell(row)));
  const fullWidths = COLUMNS.map((column, index) =>
    Math.max(column.heading.length, ...fullCells.map((row) => row[index]?.text.length ?? 0)),
  );
  const tableWidth = 2 + fullWidths.reduce((sum, width) => sum + width + 2, -2);
  const labelWidth = Math.max(
    SHORTEST_LABEL,
    (fullWidths[LABEL_COLUMN] ?? 0) - Math.max(0, tableWidth - WIDTH),
  );

  const cells = fullCells.map((row) =>
    row.map((cell, index) =>
      index === LABEL_COLUMN ? { ...cell, text: shortened(cell.text, labelWidth) } : cell,
    ),
  );
  const widths = fullWidths.map((width, index) =>
    index === LABEL_COLUMN ? Math.min(width, labelWidth) : width,
  );

  const line = (row: readonly Cell[]): string =>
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
    line(COLUMNS.map((column) => ({ text: column.heading }))).trimEnd(),
    "bold",
  );
  return [heading, ...cells.map(line)].join("\n");
};

/** Words filled to the width: the first line after one prefix, the rest after another. */
const wrap = (text: string, firstPrefix: string, restPrefix = firstPrefix): string =>
  text
    .split(" ")
    .reduce<string[]>((lines, word) => {
      const last = lines.at(-1);
      if (last === undefined) return [`${firstPrefix}${word}`];
      if (`${last} ${word}`.length > WIDTH) return [...lines, `${restPrefix}${word}`];
      return [...lines.slice(0, -1), `${last} ${word}`];
    }, [])
    .join("\n");

// ── the report ──

/** The settled outcomes come first: a figure from an arbitrary round is not an answer. */
const UNSETTLED_FINDINGS = new Set([
  "solve.did-not-converge",
  "solve.oscillates",
  "solve.still-settling",
]);

/** Wrapped as plain text and painted after, so a colour never moves a line break. */
const findingLines = (findings: readonly Finding[], paint: Paint): string[] =>
  findings.map((finding) => {
    const severity = `${finding.severity}  `;
    const ruleId = `(${finding.ruleId})`;
    const text = wrap(
      `${severity}${finding.message} ${ruleId}`,
      "  ",
      " ".repeat(2 + severity.length),
    );
    return text
      .replace(finding.severity, paint(finding.severity, SEVERITY_TONE[finding.severity]))
      .replace(ruleId, paint(ruleId, "dim"));
  });

const rounds = (solution: SolveResult): string =>
  `${solution.iterations.toString()} ${solution.iterations === 1 ? "round" : "rounds"}`;

const LABEL_WIDTH = 12;

/** One labelled figure of the system block, wrapped under its value. */
const figure = (label: string, value: string): string =>
  wrap(value, `  ${label.padEnd(LABEL_WIDTH)}`, " ".repeat(2 + LABEL_WIDTH));

const trafficIn = (workload: WorkloadInput): string => {
  const segments = workload.segments.map((segment) =>
    "share" in segment.rate
      ? `${segment.label} ${percent(segment.rate.share, 0)}`
      : `${segment.label} ${rate(segment.rate.rps)} rps`,
  );
  return `${rate(workload.rps)} rps (${segments.join(", ")})`;
};

const listed = (items: readonly string[]): string =>
  items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1) ?? ""}`;

/**
 * What the figures rest on, once per design: the nodes with a setting that is
 * not a registry default, and what a default is worth.
 */
const inputsLine = (rows: readonly NodeRow[]): string => {
  const exceptions = rows
    .filter((row) => row.inputs !== "")
    .map((row) => `${row.id} (${row.inputs})`);
  const hasDefaults = rows.some((row) => row.defaultInputs > 0);
  const advice = "State or measure one before you size with it.";

  if (exceptions.length === 0) {
    return hasDefaults
      ? `Inputs: every number setting is a registry default. ${advice}`
      : "Inputs: this design sets no number.";
  }
  if (!hasDefaults) return `Inputs: no number setting is a registry default.`;
  return `Inputs: every number setting is a registry default, except on ${listed(exceptions)}. ${advice}`;
};

/** The node using the most of its capacity, or nothing when no node carries load. */
const busiestNode = (rows: readonly NodeRow[]): string | undefined => {
  const busiest = rows
    .filter((row) => row.utilisation !== undefined && row.utilisation > 0)
    .reduce<NodeRow | undefined>(
      (most, row) =>
        most === undefined || (row.utilisation ?? 0) > (most.utilisation ?? 0) ? row : most,
      undefined,
    );
  if (busiest === undefined) return undefined;
  const name = busiest.label === "" ? busiest.id : `${busiest.id} (${busiest.label})`;
  return `${name}, at ${percent(busiest.utilisation ?? 0, 0)} of capacity`;
};

export const formatSolvedDesign = (
  solved: SolvedDesign,
  components: ReadonlyMap<string, ComponentDefinition>,
  paint: Paint = plain,
): string => {
  const { design, workload, solution } = solved;
  const isSettled = solution.outcome === "settled";
  const solverFindings = solution.findings.filter((finding) => finding.ruleId.startsWith("solve."));
  const unsettled = solverFindings.filter((finding) => UNSETTLED_FINDINGS.has(finding.ruleId));
  const others = solverFindings.filter((finding) => !UNSETTLED_FINDINGS.has(finding.ruleId));
  const rows = nodeRows(solved, components);
  const { system } = solution;
  const busiest = busiestNode(rows);

  return [
    paint(solved.path, "dim"),
    paint(design.title, "bold"),
    "",
    // Before any figure: what follows is the last round, not an answer.
    ...(isSettled
      ? []
      : [
          paint(
            wrap(
              `NOT SETTLED (${solution.outcome} after ${rounds(solution)}). The figures below are from the last round and are not an answer.`,
              "",
            ),
            "red",
          ),
          ...findingLines(unsettled, paint),
          "",
        ]),
    figure("Traffic in", trafficIn(workload)),
    figure("Served", `${rate(system.totalRps)} rps`),
    figure("p50", duration(system.p50)),
    figure("p99", duration(system.p99)),
    figure("Errors", percent(system.errorRate, 2)),
    figure("Cost", `${system.costUnits.toFixed(1)} units`),
    isSettled
      ? figure("Settled", `after ${rounds(solution)}`)
      : paint(figure("Settled", `no (${solution.outcome} after ${rounds(solution)})`), "red"),
    // A busiest node in a round that did not settle is not an answer either.
    ...(isSettled && busiest !== undefined ? [figure("Busiest", busiest)] : []),
    "",
    table(rows, paint),
    "",
    paint(wrap(inputsLine(rows), "  "), "dim"),
    ...(others.length === 0 ? [] : ["", "The solver also says:", ...findingLines(others, paint)]),
    "",
  ].join("\n");
};
