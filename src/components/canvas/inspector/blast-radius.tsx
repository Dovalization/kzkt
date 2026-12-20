"use client";

import { useState } from "react";

import { findBlastRadius } from "kzkt/simulation/blast-radius";

import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/ui/section-heading";
import { Separator } from "@/components/ui/separator";
import { STATUS_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { formatRps, isVisibleChange, signed, signedFixed } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { nodeLabel } from "../node-label";
import { components } from "../registry";
import { useSolution, useSolveInput } from "../solution-provider";
import { Reading } from "./reading";
import { STATUS_LABEL } from "./status";

import type { NodeInstance } from "kzkt/design/design";
import type { NodeImpact, SolveComparison } from "kzkt/simulation/solve-diff";

/** Interrogation rather than advisory: you ask, and the board answers (ADR-033). It runs on click, not on render. */

interface BlastRadiusProps {
  node: NodeInstance;
  /** From the component, not the resolved capacity — see the note below. */
  hasCapacity: boolean;
}

interface ImpactRowProps {
  label: string;
  impact: NodeImpact;
}

export function BlastRadius({ node, hasCapacity }: BlastRadiusProps) {
  const input = useSolveInput();
  const solution = useSolution();
  const [comparison, setComparison] = useState<SolveComparison | undefined>(undefined);

  // A client has no `replicaCapacityRps`, so stopping it changes nothing: traffic
  // enters at `RequestClass.source` whatever its replica count. Offering the
  // question and answering "nothing happens" would read as the model being
  // wrong rather than the question being inapplicable.
  if (!hasCapacity) return null;

  const run = () => {
    // Same pinned inputs, one field changed. Anything else and the delta
    // reports the difference between two questions.
    setComparison(findBlastRadius(input, node.id, solution, components));
  };

  // The node that died is the premise, not the consequence. "What breaks if
  // this dies" should not answer with "this dies".
  const elsewhere = comparison?.affected.filter((impact) => impact.nodeId !== node.id) ?? [];

  return (
    <>
      <Separator />
      <section className="flex flex-col gap-2 p-4">
        <SectionHeading>If this dies</SectionHeading>

        <Button variant="outline" size="sm" className="self-start" onClick={run}>
          What breaks?
        </Button>

        {comparison && (
          <div className="flex flex-col gap-1">
            {/* The p99 is of the requests that are answered, which is not all of them once
              the node is down. */}
            <Reading
              label="p99 of the answered"
              value={signedFixed(comparison.p99Ms, " ms")}
              isWorse={comparison.p99Ms > 0 && isVisibleChange(comparison.p99Ms)}
            />
            <Reading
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
              <Reading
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
                <h4 className="text-sm font-medium text-muted-foreground">Takes with it</h4>
                {elsewhere.map((impact) => (
                  <ImpactRow
                    key={impact.nodeId}
                    label={nodeLabel(impact.nodeId, input.design, components)}
                    impact={impact}
                  />
                ))}
              </div>
            ) : (
              <p className="text-sm leading-relaxed text-muted-foreground">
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
  const isErrorChangeVisible = isVisibleChange(impact.errorRate * 100, 1);
  // A status change with no visible change in errors says all it has to without "+0.0% errors".
  const showsErrors = isErrorChangeVisible || impact.status === undefined;

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="ml-auto text-right font-mono text-sm">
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
            <span className={TEXT_TONE[STATUS_COLOUR[impact.status.to]]}>
              {STATUS_LABEL[impact.status.to]}
            </span>
            {showsErrors && <span className="text-muted-foreground-subtle"> · </span>}
          </>
        )}
        {showsErrors && (
          <span
            className={cn(
              impact.errorRate > 0 && isErrorChangeVisible
                ? TEXT_TONE[STATUS_COLOUR.saturated]
                : "text-muted-foreground",
            )}
          >
            {signedFixed(impact.errorRate * 100, "% errors", 1)}
          </span>
        )}
      </span>
    </div>
  );
}
