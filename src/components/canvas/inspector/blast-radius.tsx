"use client";

import { useState } from "react";

import { compareSolves, type SolveComparison, withNodeDown } from "@/engine/counterfactual";
import { solve } from "@/engine/solver";
import { CLIENT_REGISTRY as REGISTRY } from "@/lib/registry";
import { cn } from "@/lib/utils";

import { useSolution, useSolveInput } from "../solution-provider";

import type { NodeImpact } from "@/engine/counterfactual";
import type { NodeInstance, NodeStatus } from "@/engine/schema";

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

const STATUS_LABEL: Record<NodeStatus, string> = {
  idle: "Idle",
  healthy: "Healthy",
  queueing: "Queueing",
  saturated: "Saturated",
  shedding: "Shedding",
  down: "Down",
};

/** Signed and explicit: "+340 ms" reads as a consequence, "340 ms" as a fact. */
const signed = (value: number, unit: string, digits = 0): string =>
  `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(digits)}${unit}`;

export function BlastRadius({ node, hasCapacity }: BlastRadiusProps) {
  const input = useSolveInput();
  const solution = useSolution();
  const [comparison, setComparison] = useState<SolveComparison | undefined>(undefined);

  // A client has no `rpsPerReplica`, so stopping it changes nothing: traffic
  // enters at `TrafficClass.source` whatever its replica count. Offering the
  // question and answering "nothing happens" would read as the model being
  // wrong rather than the question being inapplicable.
  if (!hasCapacity) return null;

  const run = () => {
    // Same pinned inputs, one field changed. Anything else and the delta
    // reports the difference between two questions.
    const after = solve(
      { ...input, scene: withNodeDown(input.scene, node.id) },
      { components: REGISTRY },
    );
    setComparison(compareSolves(solution, after));
  };

  // The node that died is the premise, not the consequence. "What breaks if
  // this dies" should not answer with "this dies".
  const elsewhere = comparison?.affected.filter((impact) => impact.nodeId !== node.id) ?? [];

  /**
   * A node's own label, then what the registry calls it, and only then an id.
   * Nodes are unlabelled until someone renames one, so the id fallback was what
   * the panel actually showed — "4badaa52 · +99.9% errors" names nothing a
   * reader can find on the board.
   */
  const nameOf = (nodeId: string): string => {
    const subject = input.scene.nodes.find((each) => each.id === nodeId);
    if (subject?.label) return subject.label;

    return REGISTRY.get(subject?.component ?? "")?.name ?? nodeId.slice(0, 8);
  };

  return (
    <section className="flex flex-col gap-2 border-t border-border p-4">
      <h3 className="text-xs tracking-wide text-muted-foreground uppercase">If this dies</h3>

      <button
        type="button"
        onClick={run}
        className="self-start rounded border border-border px-2 py-1 text-xs text-foreground hover:bg-accent/40"
      >
        {comparison ? "Ask again" : "What breaks?"}
      </button>

      {comparison && (
        <div className="flex flex-col gap-1">
          <Delta label="p99" value={signed(comparison.p99Ms, " ms")} worse={comparison.p99Ms > 0} />
          <Delta
            label="errors"
            value={signed(comparison.errorRate * 100, "%", 1)}
            worse={comparison.errorRate > 0}
          />
          {/*
            Only when it moved. `system.totalRps` is the rate ENTERING the
            graph, so a node kill never changes it — a permanent "+0 rps" row
            reads as a number that failed to update rather than one that
            correctly did not. It does move for the traffic sweep, which is why
            the field stays on `SolveComparison`.
          */}
          {comparison.totalRps !== 0 && (
            <Delta
              label="traffic"
              value={signed(comparison.totalRps, " rps")}
              worse={comparison.totalRps < 0}
            />
          )}

          {elsewhere.length > 0 ? (
            <div className="mt-2 flex flex-col gap-1">
              <h4 className="text-xs tracking-wide text-muted-foreground uppercase">
                Takes with it
              </h4>
              {elsewhere.map((impact) => (
                <ImpactRow key={impact.nodeId} label={nameOf(impact.nodeId)} impact={impact} />
              ))}
            </div>
          ) : (
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              Nothing else is affected. Whatever depends on this is not calling it on the path this
              workload exercises.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function Delta({ label, value, worse }: { label: string; value: string; worse: boolean }) {
  return (
    <div className="flex items-baseline justify-between">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span
        className={cn("font-mono text-xs", worse ? "text-destructive" : "text-muted-foreground")}
      >
        {value}
      </span>
    </div>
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
      <span className="truncate text-xs text-muted-foreground">{label}</span>
      <span className="shrink-0 font-mono text-[11px]">
        {impact.status && (
          <>
            <span className="text-muted-foreground">{STATUS_LABEL[impact.status.from]}</span>
            <span className="text-muted-foreground/50"> → </span>
            <span className="text-destructive">{STATUS_LABEL[impact.status.to]}</span>
            <span className="text-muted-foreground/50"> · </span>
          </>
        )}
        <span className={cn(impact.errorRate > 0 ? "text-destructive" : "text-muted-foreground")}>
          {signed(impact.errorRate * 100, "% errors", 1)}
        </span>
      </span>
    </div>
  );
}
