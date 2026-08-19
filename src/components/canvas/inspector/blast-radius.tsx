"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { STATUS_COLOUR, textTone } from "@/shared/lib/colours";
import { formatRps, isVisibleChange } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";
import { compareSolves, type SolveComparison } from "@/simulation/solve-diff";
import { solve } from "@/simulation/solver";

import { nodeLabel } from "../node-label";
import { components } from "../registry";
import { useSolution, useSolveInput } from "../solution-provider";
import { Readout } from "./readout";
import { STATUS_LABEL } from "./status";

import type { Design, NodeInstance } from "@/design/design";
import type { NodeImpact } from "@/simulation/solve-diff";

/**
 * Interrogation rather than advisory: you ask, and the board answers.
 *
 * The rules push — they volunteer what they noticed. This pulls. It is the half
 * of `docs/DESIGN.md`'s "advisory must not nag" that makes the other half
 * bearable, and it exists because the most useful question about a design is
 * usually one nobody thought to write a rule for.
 *
 * Runs on click, not on render. One extra `solve()` is cheap, but a
 * counterfactual that computed itself continuously would be back to
 * volunteering — and it would be answering a question nobody asked on every
 * node the pointer touched.
 */

interface BlastRadiusProps {
  node: NodeInstance;
  /** From the component, not the resolved capacity — see the note below. */
  hasCapacity: boolean;
}

interface ImpactRowProps {
  label: string;
  impact: NodeImpact;
}

/**
 * Signed and explicit: "+340 ms" reads as a consequence, "340 ms" as a fact.
 *
 * Takes the magnitude already written out, so each delta can use the formatter
 * its unit deserves — a rate goes through `formatRps` and gets `2.4k`, a
 * duration and a percentage do not.
 */
const signed = (value: number, magnitude: string): string =>
  `${value >= 0 ? "+" : "−"}${magnitude}`;

/** The common case: a fixed number of decimals and a literal unit. */
const signedFixed = (value: number, unit: string, digits = 0): string =>
  signed(value, `${Math.abs(value).toFixed(digits)}${unit}`);

/**
 * The same design with one node stopped — asking a question by solving a
 * design that does not exist.
 *
 * `solve()` is pure, so this is a second call rather than a second engine.
 * **It produces a design to solve, never a design to keep**: not a `Command`,
 * must not enter the history, must never be applied so the user can "see it"
 * — a node kill in the undo stack would change a design's identity in order to
 * ask a question about it.
 *
 * `replicas: 0` is the whole mechanism and needs no schema support: the
 * solver already reports `down` for a node with capacity and no replicas
 * (`statusFrom`), already gives it `effectiveRps: 0`, and already sheds
 * everything offered to it. A client is unaffected, correctly: it declares no
 * `rpsPerReplica`, so `hasCapacity` is already false and this component
 * returns before ever calling it — see the guard below.
 */
const withNodeDown = (design: Design, nodeId: string): Design => ({
  ...design,
  nodes: design.nodes.map((node) => (node.id === nodeId ? { ...node, replicas: 0 } : node)),
});

export function BlastRadius({ node, hasCapacity }: BlastRadiusProps) {
  const input = useSolveInput();
  const solution = useSolution();
  const [comparison, setComparison] = useState<SolveComparison | undefined>(undefined);

  // A client has no `rpsPerReplica`, so stopping it changes nothing: traffic
  // enters at `TrafficSegment.source` whatever its replica count. Offering the
  // question and answering "nothing happens" would read as the model being
  // wrong rather than the question being inapplicable.
  if (!hasCapacity) return null;

  const run = () => {
    // Same pinned inputs, one field changed. Anything else and the delta
    // reports the difference between two questions.
    const after = solve(
      { ...input, design: withNodeDown(input.design, node.id) },
      { components: components },
    );
    setComparison(compareSolves(solution, after));
  };

  // The node that died is the premise, not the consequence. "What breaks if
  // this dies" should not answer with "this dies".
  const elsewhere = comparison?.affected.filter((impact) => impact.nodeId !== node.id) ?? [];

  return (
    <>
      <Separator />
      <section className="flex flex-col gap-2 p-4">
        <h3 className="text-sm tracking-wide text-muted-foreground uppercase">If this dies</h3>

        <Button variant="outline" size="sm" className="self-start" onClick={run}>
          {comparison ? "Ask again" : "What breaks?"}
        </Button>

        {comparison && (
          <div className="flex flex-col gap-1">
            <Readout
              label="p99"
              value={signedFixed(comparison.p99Ms, " ms")}
              isWorse={comparison.p99Ms > 0 && isVisibleChange(comparison.p99Ms)}
            />
            <Readout
              label="errors"
              value={signedFixed(comparison.errorRate * 100, "%", 1)}
              isWorse={comparison.errorRate > 0 && isVisibleChange(comparison.errorRate * 100, 1)}
            />
            {/*
            Only when it moved. `system.totalRps` is the rate ENTERING the
            graph, so a node kill never changes it — a permanent "+0 rps" row
            reads as a number that failed to update rather than one that
            correctly did not. It does move for the traffic sweep, which is why
            the field stays on `SolveComparison`.
          */}
            {comparison.totalRps !== 0 && (
              <Readout
                label="traffic"
                value={signed(
                  comparison.totalRps,
                  `${formatRps(Math.abs(comparison.totalRps))} rps`,
                )}
                isWorse={comparison.totalRps < 0}
              />
            )}

            {elsewhere.length > 0 ? (
              <div className="mt-2 flex flex-col gap-1">
                <h4 className="text-sm tracking-wide text-muted-foreground uppercase">
                  Takes with it
                </h4>
                {elsewhere.map((impact) => (
                  <ImpactRow
                    key={impact.nodeId}
                    label={nodeLabel(impact.nodeId, input.design, components)}
                    impact={impact}
                  />
                ))}
              </div>
            ) : (
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                Nothing else is affected. Whatever depends on this is not calling it on the path
                this workload exercises.
              </p>
            )}
          </div>
        )}
      </section>
    </>
  );
}

/**
 * Errors first, because that is usually the whole answer. A hard-down
 * dependency fails fast rather than hanging, so callers keep their status and
 * lose their requests — showing only a status transition would leave this
 * section empty in exactly the case it exists for.
 */
function ImpactRow({ label, impact }: ImpactRowProps) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="truncate text-sm text-muted-foreground">{label}</span>
      <span className="shrink-0 font-mono text-sm">
        {impact.status && (
          <>
            <span className="text-muted-foreground">{STATUS_LABEL[impact.status.from]}</span>
            <span className="text-muted-foreground-subtle"> → </span>
            {/*
              The status's OWN colour, not one red for all of them. The board
              keeps five distinct positions on the ramp -- queueing amber,
              shedding orange, saturated red, down violet -- and this collapsed
              four of them into a red that belongs to none: a node that started
              queueing read exactly like one that fell over.
            */}
            <span className={cn(textTone({ tone: STATUS_COLOUR[impact.status.to] }))}>
              {STATUS_LABEL[impact.status.to]}
            </span>
            <span className="text-muted-foreground-subtle"> · </span>
          </>
        )}
        <span
          className={cn(
            impact.errorRate > 0 && isVisibleChange(impact.errorRate * 100, 1)
              ? textTone({ tone: STATUS_COLOUR.saturated })
              : "text-muted-foreground",
          )}
        >
          {signedFixed(impact.errorRate * 100, "% errors", 1)}
        </span>
      </span>
    </div>
  );
}
