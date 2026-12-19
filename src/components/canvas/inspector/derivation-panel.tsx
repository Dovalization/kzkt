"use client";

import { getEdge } from "kzkt/design/lookup";

import { buildEdgeSelection } from "@/board/store";
import { SectionHeading } from "@/components/ui/section-heading";
import { Separator } from "@/components/ui/separator";
import { formatRps } from "@/shared/lib/format";

import { useInteractionStore } from "../interaction-provider";
import { edgeLabel } from "../node-label";
import { components } from "../registry";
import { useSolvedDesign, useSolveInput } from "../solution-provider";
import { ConfidenceMark, toTermSoftTier } from "./confidence-mark";
import { toTermTitle, toTitledEquation, toWrappableEquation } from "./term-titles";

import type { NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Derivation } from "kzkt/simulation/output";

interface DerivationPanelProps {
  heading: string;
  derivation: Derivation;
  /**
   * For the tier beside a term that names a registry figure. The equation's
   * inputs are where a user argues with the number, so it is where knowing
   * that `replicaCapacityRps` is a rule of thumb actually changes what they do.
   */
  component: ComponentDefinition;
  statedParams?: NodeInstance["params"];
}

const round = (value: number) =>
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
const formatTermValue = (term: Derivation["terms"][number]): string => {
  if (term.unit === "percent") return `${round(term.value * 100)}%`;
  if (term.unit === "rps") return `${formatRps(term.value)} rps`;
  return `${round(term.value)}${term.unit && term.unit !== "count" ? ` ${term.unit}` : ""}`;
};

/**
 * The solver's working, which is the answer to "why is this 320%?".
 *
 * The equation is shown and never evaluated — it is a sentence about how the
 * number was reached, not an expression the tool computes. Showing the terms
 * beside it is what turns a percentage into something arguable: a user who
 * disagrees can see exactly which input they disagree with.
 */
export function DerivationPanel({
  heading,
  derivation,
  component,
  statedParams,
}: DerivationPanelProps) {
  const interaction = useInteractionStore();
  const design = useSolvedDesign();
  const { workload } = useSolveInput();
  const requestClassLabels = new Map(
    workload.requestClasses.map((requestClass) => [requestClass.id, requestClass.label]),
  );
  const edgeNames = new Map(
    derivation.terms.flatMap((term): [string, string][] => {
      if (term.fromEdge === undefined) return [];
      const edge = getEdge(design, term.fromEdge);
      return [[term.fromEdge, edge?.label ?? edgeLabel(term.fromEdge, design, components)]];
    }),
  );

  return (
    <>
      <Separator />
      <section className="flex flex-col gap-2 p-4">
        <SectionHeading>{heading}</SectionHeading>

        <p className="font-mono text-sm leading-relaxed text-foreground">
          {toWrappableEquation(toTitledEquation(derivation.equation))}
        </p>

        <dl className="flex flex-col gap-1">
          {derivation.terms.map((term) => {
            const soft = toTermSoftTier(component, term.label, statedParams);
            const { fromEdge } = term;
            const edgeName = fromEdge === undefined ? undefined : edgeNames.get(fromEdge);

            return (
              <div key={term.label} className="flex items-baseline justify-between gap-3">
                <dt className="flex items-baseline gap-2 text-sm text-muted-foreground">
                  {fromEdge === undefined ? (
                    toTermTitle(term.label)
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        interaction.getState().setSelection(buildEdgeSelection(fromEdge));
                      }}
                      className="-mx-1 flex items-baseline gap-1 rounded-sm px-1 text-left transition-colors outline-none hover:bg-accent/40 focus-ring"
                    >
                      {toTermTitle(term.label)} · {edgeName}
                      <span aria-hidden="true">›</span>
                    </button>
                  )}
                  {soft && <ConfidenceMark {...soft} />}
                </dt>
                <dd className="font-mono text-sm">{formatTermValue(term)}</dd>
              </div>
            );
          })}
        </dl>

        {derivation.contributors && derivation.contributors.length > 0 && (
          <div className="mt-1 flex flex-col gap-1">
            <h4 className="text-sm font-medium text-muted-foreground">Where it came from</h4>
            {/*
            Clickable, which `schema.ts` has claimed of `contributors` since the
            first solver and nothing delivered until the findings panel made
            selecting-from-the-sidebar an ordinary thing to do. Following a
            number back to the edge that produced it is the difference between
            a derivation you read and one you can argue with.
          */}
            {derivation.contributors.map((contributor) => {
              const requestClassLabel =
                contributor.requestClassId === undefined
                  ? "All traffic"
                  : (requestClassLabels.get(contributor.requestClassId) ??
                    contributor.requestClassId);
              return (
                <button
                  type="button"
                  key={`${contributor.edgeId}:${contributor.requestClassId ?? ""}`}
                  onClick={() => {
                    interaction.getState().setSelection(buildEdgeSelection(contributor.edgeId));
                  }}
                  className="-mx-1 flex items-baseline justify-between gap-3 rounded-sm px-1 py-0.5 text-left transition-colors outline-none hover:bg-accent/40 focus-ring"
                >
                  <span className="truncate text-sm text-muted-foreground">
                    {requestClassLabel}
                  </span>
                  <span className="font-mono text-sm">
                    {formatRps(contributor.rps)} rps · {Math.round(contributor.sharePct)}%
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
