"use client";

import { getEdgeDisplayName } from "kzkt/design/display-name";

import { buildEdgeSelection } from "@/board/store";
import { formatRps } from "@/shared/lib/format";

import { useInteractionStore } from "../interaction-provider";
import { components } from "../registry";
import { useSolution, useSolvedDesign, useSolveInput } from "../solution-provider";
import { ConfidenceLabel, toTermSoftTier } from "./confidence-mark";
import { toTermTitle, toTitledEquation, toWrappableEquation } from "./term-titles";

import type { NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Derivation, SolveResult } from "kzkt/simulation/output";

type Contributor = NonNullable<Derivation["contributors"]>[number];

interface FormulaProps {
  derivation: Derivation;
  /** What `result` is a figure of: the utilisation fraction, or a rate. */
  resultUnit: "percent" | "rps";
  /**
   * For the tier beside a term that names a registry figure. The equation's
   * inputs are where a user argues with the number, so it is where knowing
   * that `replicaCapacityRps` is a rule of thumb actually changes what they do.
   */
  component: ComponentDefinition;
  statedParams?: NodeInstance["params"];
  /** Called after a press has selected an edge, so the popover that holds this can close. */
  onSelectEdge?: () => void;
}

interface ClassContribution {
  requestClassId: string;
  rps: number;
}

interface EdgeContribution {
  edgeId: string;
  /** What the edge sent, with its retries. */
  rps: number;
  retriesRps: number;
  sharePct: number;
  /** The classes that crossed it, when it carried more than one. */
  byClass: ClassContribution[];
}

/** Under a hundredth of what an edge sent, its retries are not worth a line. */
const SMALLEST_SHOWN_RETRIES = 0.01;

const toRounded = (value: number) =>
  Math.abs(value) >= 100 ? Math.round(value) : Number(value.toFixed(2));

/**
 * A `percent` term stores the same 0–1 fraction every status reading in the
 * inspector does (see `shared/lib/format.ts`'s `formatUtilisation`) — it is
 * not pre-scaled, so the renderer is what turns it into the number and the
 * `%` a user expects, the same way every other percent in this app is shown.
 *
 * An `rps` term goes through `formatRps` so the working quotes the same figure
 * the readings above it do. A derivation exists to be argued with, and one that
 * says `24000` beside a panel saying `24k` invites the user to wonder whether
 * they are the same number.
 */
const formatTermValue = (term: Pick<Derivation["terms"][number], "value" | "unit">): string => {
  if (term.unit === "percent") return `${toRounded(term.value * 100)}%`;
  if (term.unit === "rps") return `${formatRps(term.value)} rps`;
  return `${toRounded(term.value)}${term.unit && term.unit !== "count" ? ` ${term.unit}` : ""}`;
};

/**
 * One entry per edge, largest first, with the classes that crossed it.
 *
 * A contributor counts the calls before their retries, and the node is offered the calls with them.
 * So the rate comes from what the edge sent, and the shares are shares of what the node is offered.
 */
const buildEdgeContributions = (
  contributors: readonly Contributor[],
  edges: SolveResult["edges"],
): EdgeContribution[] => {
  const grouped = new Map<string, Omit<EdgeContribution, "sharePct">>();
  contributors.forEach(({ edgeId, requestClassId, rps }) => {
    const entry = grouped.get(edgeId) ?? { edgeId, rps: 0, retriesRps: 0, byClass: [] };
    const ofClass = edges[edgeId]?.byRequestClass?.[requestClassId ?? ""];
    const sentRps = ofClass?.attemptedRps ?? rps;
    entry.rps += sentRps;
    entry.retriesRps += sentRps - rps;
    if (requestClassId !== undefined) entry.byClass.push({ requestClassId, rps: sentRps });
    grouped.set(edgeId, entry);
  });

  const entries = [...grouped.values()];
  const totalRps = entries.reduce((sum, entry) => sum + entry.rps, 0);
  return entries
    .map((entry) => ({ ...entry, sharePct: totalRps > 0 ? (entry.rps / totalRps) * 100 : 0 }))
    .sort((first, second) => second.rps - first.rps);
};

/**
 * The solver's working, which is the answer to "why is this 320%?".
 *
 * The equation is shown and never evaluated — it is a sentence about how the
 * number was reached, not an expression the tool computes. Showing the terms
 * beside it is what turns a percentage into something arguable: a user who
 * disagrees can see exactly which input they disagree with.
 *
 * It is the content of the Formula popover, which the ⓘ beside a figure opens.
 */
export function Formula({
  derivation,
  resultUnit,
  component,
  statedParams,
  onSelectEdge,
}: FormulaProps) {
  const interaction = useInteractionStore();
  const design = useSolvedDesign();
  const { workload } = useSolveInput();
  const requestClassLabels = new Map(
    workload.requestClasses.map((requestClass) => [requestClass.id, requestClass.label]),
  );
  const getEdgeName = (edgeId: string): string =>
    getEdgeDisplayName(edgeId, design, components, workload.requestClasses);
  const selectEdge = (edgeId: string): void => {
    interaction.getState().setSelection(buildEdgeSelection(edgeId));
    onSelectEdge?.();
  };
  const { edges } = useSolution();
  const edgeContributions = buildEdgeContributions(derivation.contributors ?? [], edges);

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Formula</h3>

      <p className="font-mono text-sm leading-relaxed text-foreground">
        {toWrappableEquation(toTitledEquation(derivation.equation))}
      </p>

      <dl className="flex flex-col gap-1">
        {derivation.terms.map((term) => {
          const soft = toTermSoftTier(component, term.label, statedParams);
          const { fromEdge } = term;

          return (
            <div key={term.label} className="flex items-baseline justify-between gap-3">
              <dt className="flex items-baseline gap-2 text-sm text-muted-foreground">
                {fromEdge === undefined ? (
                  toTermTitle(term.label)
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      selectEdge(fromEdge);
                    }}
                    className="-mx-1 flex items-baseline gap-1 rounded-sm px-1 text-left transition-colors outline-none hover:bg-accent/40 focus-ring"
                  >
                    {toTermTitle(term.label)} · {getEdgeName(fromEdge)}
                    <span aria-hidden="true">›</span>
                  </button>
                )}
                {soft && <ConfidenceLabel label={soft.label} />}
              </dt>
              <dd className="font-mono text-sm">{formatTermValue(term)}</dd>
            </div>
          );
        })}
      </dl>

      <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2">
        <span className="text-sm text-muted-foreground">Result</span>
        <span className="font-mono text-sm">
          {formatTermValue({ value: derivation.result, unit: resultUnit })}
        </span>
      </div>

      {edgeContributions.length > 0 && (
        <div className="flex flex-col gap-1">
          <h4 className="text-sm font-medium text-muted-foreground">Where it came from</h4>
          {edgeContributions.map((edge) => (
            <button
              type="button"
              key={edge.edgeId}
              onClick={() => {
                selectEdge(edge.edgeId);
              }}
              className="-mx-1 flex flex-col gap-0.5 rounded-sm px-1 py-0.5 text-left transition-colors outline-none hover:bg-accent/40 focus-ring"
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="truncate text-sm text-muted-foreground">
                  {getEdgeName(edge.edgeId)}
                </span>
                <span className="font-mono text-sm">
                  {formatRps(edge.rps)} rps · {Math.round(edge.sharePct)}%
                </span>
              </span>
              {edge.byClass.length > 1 && (
                <span className="text-xs text-muted-foreground-subtle">
                  {edge.byClass
                    .map(
                      (contributor) =>
                        `${requestClassLabels.get(contributor.requestClassId) ?? contributor.requestClassId} ${formatRps(contributor.rps)} rps`,
                    )
                    .join(" · ")}
                </span>
              )}
              {edge.retriesRps >= edge.rps * SMALLEST_SHOWN_RETRIES && (
                <span className="text-xs text-muted-foreground-subtle">
                  {formatRps(edge.retriesRps)} rps are retries
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
