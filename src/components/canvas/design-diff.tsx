"use client";

import { useMemo, useState } from "react";

import { diffDesigns, isEmptyDiff } from "kzkt/design/diff";
import { designAt } from "kzkt/design/store";
import { compareSolves } from "kzkt/simulation/solve-diff";
import { solve } from "kzkt/simulation/solver";
import { GitCompare } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  formatErrorRate,
  formatLatency,
  roundedErrorPercent,
  roundedLatencyMs,
} from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { useDesign } from "./design-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { edgeLabel, nodeLabel } from "./node-label";
import { components } from "./registry";
import { useSolution, useSolveInput } from "./solution-provider";

import type { Design } from "kzkt/design/design";
import type { DesignDiff } from "kzkt/design/diff";
import type { ComponentDefinition } from "kzkt/registry/component";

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
 *
 * Lives beside the timeline rather than in the inspector's empty state now.
 * The pin comes from a bar in the timeline, and the inspector is
 * selection-driven — click a node mid-comparison and the sidebar used to swap
 * to that node's panel, taking the comparison off screen while the pin stayed
 * live in state. A popover anchored to the strip that made the pin stays
 * reachable regardless of what else is selected, the same reasoning
 * `issues-panel.tsx` moved on.
 *
 * **Two states, not one.** `comparisonPosition` is the pin and outlives the
 * popover — it is store state, read by the timeline's own bars to draw the
 * ring around whichever one is pinned. `isOpen` is only whether the detail is
 * showing right now. Collapsing them was tried first and undid the reason
 * this moved: an outside click closing the popover would have to mean either
 * "closed, still pinned" or "unpinned", and `comparisonPosition` can only say
 * one of those. Selecting a node is an outside click, so the version that
 * cleared the pin on close unpinned the comparison the moment you clicked
 * anything to inspect it — the exact loss this file exists to stop. `Clear`
 * is the one control that unpins; the trigger and outside-click only ever
 * toggle `isOpen`, which is why `handleOpenChange` is `setIsOpen` directly.
 */

interface DesignDiffProps {
  /**
   * The timeline's own current-point label, folded into the trigger as
   * "pinned → current" instead of sitting beside it as a second, separately
   * rendered label. Two readings in the timeline's own header row — "scaled
   * to 2" pinned, "scaled to 3" current — read as one repeated the moment
   * they're adjacent, since both come from the same generic vocabulary of
   * edit labels. The arrow is what a reader already parses as "these are two
   * different points" everywhere else this shape appears — `DeltaRow` below,
   * `describeChanges`' own replica-count lines — so reusing it here costs nothing
   * new to learn.
   */
  currentLabel: string;
}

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
 * Exported for `commits-panel.tsx`, which asks the same question of two commits
 * that this asks of two log positions. One vocabulary for "what changed", or a
 * reader learns two.
 *
 * Node ids are useless on their own — "4badaa52 ×3 → ×8" names nothing — so
 * every line resolves through `nodeLabel`, and against the side the node
 * actually exists on: a removed node is not in the current design, and looking
 * it up there would print a truncated id for the one case the line is about.
 */
export const describeChanges = (
  diff: DesignDiff,
  before: Design,
  after: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): string[] => {
  const labelBefore = (id: string) => nodeLabel(id, before, components);
  const labelAfter = (id: string) => nodeLabel(id, after, components);

  return [
    ...(diff.titleChanged === undefined
      ? []
      : [`renamed “${diff.titleChanged.from}” → “${diff.titleChanged.to}”`]),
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
    ...diff.edgesAdded.map((id) => `connected ${edgeLabel(id, after, components)}`),
    ...diff.edgesRemoved.map((id) => `disconnected ${edgeLabel(id, before, components)}`),
    ...diff.edgesChanged.map(
      ({ edgeId, patch }) =>
        `${edgeLabel(edgeId, after, components)} — ${Object.keys(patch).join(", ")}`,
    ),
    ...diff.groupsAdded.map((id) => `grouped ${id}`),
    ...diff.groupsRemoved.map((id) => `ungrouped ${id}`),
    ...diff.groupsChanged.map((id) => `regrouped ${id}`),
  ];
};

export function DesignDiff({ currentLabel }: DesignDiffProps) {
  const comparisonPosition = useInteraction((state) => state.comparisonPosition);
  const interaction = useInteractionStore();

  const base = useDesign((state) => state.base);
  const basePosition = useDesign((state) => state.basePosition);
  const history = useDesign((state) => state.history);

  const input = useSolveInput();
  const solution = useSolution();

  const comparison = useMemo(() => {
    if (comparisonPosition === undefined) return undefined;

    const before = designAt({ base, basePosition, history }, comparisonPosition);
    // Only `design` differs. See the note above — this is what makes the answer
    // attributable rather than a comparison of two different questions.
    const beforeSolution = solve({ ...input, design: before }, { components: components });

    return {
      before,
      diff: diffDesigns(before, input.design),
      moved: compareSolves(beforeSolution, solution),
      system: beforeSolution.system,
      // `basePosition` rather than `0`: with a window of a longer persisted
      // log, the earliest point this store holds is where the window starts,
      // not where the document did.
      label:
        comparisonPosition === basePosition
          ? "opened"
          : (history[comparisonPosition - basePosition - 1]?.label ?? "an earlier edit"),
    };
  }, [comparisonPosition, base, basePosition, history, input, solution]);

  const [isOpen, setIsOpen] = useState(false);
  // Which pin `isOpen` last reacted to, so a fresh pin — including re-pinning
  // a different bar while this one is showing — opens the popover without a
  // second click, the same immediacy the sidebar version had for free.
  // Adjusting state during render rather than `useEffect`: this only ever
  // needs to happen before the JSX below reads `isOpen`, never after.
  const [lastOpenedPosition, setLastOpenedPosition] = useState(comparisonPosition);
  if (comparisonPosition !== lastOpenedPosition) {
    setLastOpenedPosition(comparisonPosition);
    if (comparisonPosition !== undefined) setIsOpen(true);
  }

  if (!comparison) return null;

  const { diff, moved, system, label, before } = comparison;
  const lines = describeChanges(diff, before, input.design, components);

  const clearComparison = () => {
    interaction.getState().setComparisonPosition(undefined);
  };

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={`Compared with ${label}, now at ${currentLabel} — click to view`}
            className="inline-flex min-w-0 shrink-0 items-center gap-1.5 rounded-sm align-baseline text-muted-foreground transition-colors outline-none hover:text-foreground focus-ring"
          />
        }
      >
        <GitCompare aria-hidden className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate">
          {label}
          <span className="mx-1 text-muted-foreground-subtle">→</span>
          {currentLabel}
        </span>
      </PopoverTrigger>

      <PopoverContent
        aria-label="Comparison"
        side="top"
        align="start"
        sideOffset={8}
        className="w-96 max-w-none gap-3"
      >
        <header className="flex items-baseline justify-between gap-2">
          <h3 className="min-w-0 truncate text-sm tracking-wide text-muted-foreground uppercase">
            {`Compared with ${label}`}
          </h3>
          <Button
            variant="ghost"
            size="xs"
            className="shrink-0 text-muted-foreground"
            onClick={clearComparison}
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
                  {`${nodeLabel(impact.nodeId, input.design, components)} ${impact.status?.from ?? ""} → ${impact.status?.to ?? ""}`}
                </p>
              ))}
          </div>
        )}

        <div className="flex flex-col gap-1">
          <h4 className="text-sm tracking-wide text-muted-foreground uppercase">What changed</h4>
          <ChangeList diff={diff} lines={lines} />
        </div>
      </PopoverContent>
    </Popover>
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
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono">
        <span className="text-muted-foreground-subtle">{before}</span>
        <span className="mx-1 text-muted-foreground-subtle">→</span>
        <span className="text-foreground">{after}</span>
        <span
          className={cn(
            // Wide enough for "+54.0 points" on one line. Narrower and the
            // delta wraps under the arrow, which reads as a second row.
            "ml-2 inline-block w-24 shrink-0 text-right",
            // Positive is worse for both metrics here, which is why
            // `SolveComparison` signs them rather than reporting magnitudes.
            delta === 0 && "text-muted-foreground-subtle",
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
