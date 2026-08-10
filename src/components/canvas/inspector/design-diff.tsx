"use client";

import { useMemo } from "react";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { diffDesigns, isEmptyDiff } from "@/design/diff";
import { designAt } from "@/design/store";
import { CLIENT_REGISTRY as REGISTRY } from "@/registry/loader";
import {
  formatErrorRate,
  formatLatency,
  roundedErrorPercent,
  roundedLatencyMs,
} from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";
import { compareSolves } from "@/simulation/solve-diff";
import { solve } from "@/simulation/solver";

import { useDesign } from "../design-provider";
import { useInteraction, useInteractionStore } from "../interaction-provider";
import { edgeLabel, nodeLabel } from "../node-label";
import { useSolution, useSolveInput } from "../solution-provider";

import type { Design } from "@/design/design";
import type { DesignDiff } from "@/design/diff";

/**
 * Two points in the log, one pinned workload, side by side.
 *
 * `docs/DESIGN.md` item 3. The pinned point comes from the timeline, and the
 * comparison runs `solve` a second time on the reconstructed design — which is
 * exact rather than approximate, because `solve()` is pure and the log can
 * rebuild any point it has.
 *
 * **The before side is solved from `useSolveInput()` with only `design`
 * replaced.** That is the attributable property made structural rather than
 * remembered: the workload, the traffic factor and the registry version cannot
 * drift between the two sides, because there is only one of each. A difference
 * here is a difference in the design.
 *
 * Two questions, in the order they get asked. Did it help — the solved deltas,
 * first, because that is why anyone pinned a point. Then what changed, which is
 * the structural diff and the thing you act on.
 */

interface DeltaRowProps {
  label: string;
  before: string;
  after: string;
  /** Signed, and positive means worse for every metric shown here. */
  delta: number;
  format: (value: number) => string;
}

interface ChangeListProps {
  diff: DesignDiff;
  lines: string[];
}

/**
 * The structural changes, as lines someone can read.
 *
 * Node ids are useless on their own — "4badaa52 ×3 → ×8" names nothing — so
 * every line resolves through `nodeLabel`, and against the side the node
 * actually exists on: a removed node is not in the current design, and looking
 * it up there would print a truncated id for the one case the line is about.
 */
const changeLines = (diff: DesignDiff, before: Design, after: Design): string[] => {
  const labelBefore = (id: string) => nodeLabel(id, before, REGISTRY);
  const labelAfter = (id: string) => nodeLabel(id, after, REGISTRY);

  return [
    ...diff.nodesAdded.map((id) => `added ${labelAfter(id)}`),
    ...diff.nodesRemoved.map((id) => `removed ${labelBefore(id)}`),
    ...diff.replicasChanged.map(
      ({ nodeId, from, to }) => `${labelAfter(nodeId)} ×${from.toString()} → ×${to.toString()}`,
    ),
    ...diff.paramsChanged.map(
      ({ nodeId, key, from, to }) =>
        `${labelAfter(nodeId)} ${key} ${from === undefined ? "default" : String(from)} → ${
          to === undefined ? "default" : String(to)
        }`,
    ),
    ...diff.edgesAdded.map((id) => `connected ${edgeLabel(id, after, REGISTRY)}`),
    ...diff.edgesRemoved.map((id) => `disconnected ${edgeLabel(id, before, REGISTRY)}`),
    ...diff.edgesChanged.map(
      ({ edgeId, patch }) =>
        `${edgeLabel(edgeId, after, REGISTRY)} — ${Object.keys(patch).join(", ")}`,
    ),
    ...diff.groupsAdded.map((id) => `grouped ${id}`),
    ...diff.groupsRemoved.map((id) => `ungrouped ${id}`),
    ...diff.groupsChanged.map((id) => `regrouped ${id}`),
  ];
};

export function DesignDiff() {
  const comparisonCursor = useInteraction((state) => state.comparisonCursor);
  const interaction = useInteractionStore();

  const base = useDesign((state) => state.base);
  const history = useDesign((state) => state.history);

  const input = useSolveInput();
  const solution = useSolution();

  const comparison = useMemo(() => {
    if (comparisonCursor === undefined) return undefined;

    const before = designAt({ base, history }, comparisonCursor);
    // Only `design` differs. See the note above — this is what makes the answer
    // attributable rather than a comparison of two different questions.
    const beforeSolution = solve({ ...input, design: before }, { components: REGISTRY });

    return {
      before,
      diff: diffDesigns(before, input.design),
      moved: compareSolves(beforeSolution, solution),
      system: beforeSolution.system,
      label:
        comparisonCursor === -1
          ? "opened"
          : (history[comparisonCursor]?.label ?? "an earlier edit"),
    };
  }, [comparisonCursor, base, history, input, solution]);

  if (!comparison) return null;

  const { diff, moved, system, label, before } = comparison;
  const lines = changeLines(diff, before, input.design);

  return (
    <>
      <Separator />
      <section className="flex flex-col gap-3 p-4">
        <header className="flex items-baseline justify-between gap-2">
          <h3 className="min-w-0 truncate text-sm tracking-wide text-muted-foreground uppercase">
            {`Compared with ${label}`}
          </h3>
          <Button
            variant="ghost"
            size="xs"
            className="shrink-0 text-muted-foreground"
            onClick={() => {
              interaction.getState().setComparisonCursor(undefined);
            }}
          >
            Clear
          </Button>
        </header>

        <div className="flex flex-col gap-1">
          <DeltaRow
            label="p99"
            before={formatLatency(system.p99)}
            after={formatLatency(solution.system.p99)}
            // Rounded on both sides at the precision `formatLatency` prints,
            // then subtracted — never the raw solve difference. That raw
            // difference used to decide "changed" against a threshold tuned
            // independently of the display rounding, so two values a hair
            // apart could print different strings while this called them the
            // same, or print the same string while this called them different.
            delta={roundedLatencyMs(solution.system.p99) - roundedLatencyMs(system.p99)}
            format={(value) => `${value > 0 ? "+" : "−"}${formatLatency(Math.abs(value))}`}
          />
          <DeltaRow
            label="errors"
            before={formatErrorRate(system.errorRate)}
            after={formatErrorRate(solution.system.errorRate)}
            delta={
              (roundedErrorPercent(solution.system.errorRate) -
                roundedErrorPercent(system.errorRate)) /
              100
            }
            format={(value) => `${value > 0 ? "+" : "−"}${Math.abs(value * 100).toFixed(1)} points`}
          />
        </div>

        {/* Which nodes the change reached. Distinct from the structural list
          below: one is what you did, this is what it did. */}
        {(moved.affected.length > 0 || moved.appeared.length > 0) && (
          <div className="flex flex-col gap-1">
            {moved.affected
              .filter((impact) => impact.status)
              .map((impact) => (
                <p key={impact.nodeId} className="text-sm text-muted-foreground">
                  {`${nodeLabel(impact.nodeId, input.design, REGISTRY)} ${impact.status?.from ?? ""} → ${impact.status?.to ?? ""}`}
                </p>
              ))}
          </div>
        )}

        <div className="flex flex-col gap-1">
          <h4 className="text-sm text-muted-foreground/70">What changed</h4>
          <ChangeList diff={diff} lines={lines} />
        </div>
      </section>
    </>
  );
}

/**
 * `isEmptyDiff` decides whether these are the same design, and the lines only
 * describe it.
 *
 * Deliberately not `lines.length === 0`, which agrees today and would stop
 * agreeing the moment a field is added to `DesignDiff` without a line for it —
 * and it would stop agreeing by claiming nothing changed, which is the one
 * answer this panel must never get wrong. `diffDesigns` is tested for
 * completeness against `canonicalDesignForm`, so the diff itself is the
 * authority; the third branch is what happens when this file falls behind it.
 */
function ChangeList({ diff, lines }: ChangeListProps) {
  if (isEmptyDiff(diff)) {
    return (
      <p className="text-sm leading-relaxed text-muted-foreground">
        Nothing. Whatever happened between these two points cancelled out — this is the same design.
      </p>
    );
  }

  if (lines.length === 0) {
    return (
      <p className="text-sm leading-relaxed text-muted-foreground">
        These two differ in a way this panel does not describe yet.
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-0.5">
      {lines.map((line) => (
        <li key={line} className="text-sm text-foreground">
          {line}
        </li>
      ))}
    </ul>
  );
}

function DeltaRow({ label, before, after, delta, format }: DeltaRowProps) {
  return (
    <div className="flex items-baseline justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono">
        <span className="text-muted-foreground/70">{before}</span>
        <span className="mx-1 text-muted-foreground/40">→</span>
        <span className="text-foreground">{after}</span>
        <span
          className={cn(
            // Wide enough for "+54.0 points" on one line. Narrower and the
            // delta wraps under the arrow, which reads as a second row.
            "ml-2 inline-block w-24 shrink-0 text-right",
            // Positive is worse for both metrics here, which is why
            // `SolveComparison` signs them rather than reporting magnitudes.
            delta === 0 && "text-muted-foreground/50",
            delta > 0 && "text-destructive",
            delta < 0 && "text-primary",
          )}
        >
          {delta === 0 ? "no change" : format(delta)}
        </span>
      </span>
    </div>
  );
}
