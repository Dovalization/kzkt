"use client";

import { useDeferredValue, useMemo, useState } from "react";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { designAt } from "@/design/store";
import { ERROR_FLOOR, formatErrorRate, formatLatency } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";
import { createSolveCache } from "@/simulation/cache";

import { DesignDiff } from "./design-diff";
import { useDesign } from "./design-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { useRegistry } from "./registry-provider";
import { useSolveInput } from "./solution-provider";

/**
 * How a number moved while you were editing.
 *
 * `docs/DESIGN.md` item 4, and the payoff for undo replaying rather than
 * inverting: every point behind the cursor is a design the log can reconstruct,
 * and `solve()` is pure, so re-deriving one is exact rather than remembered.
 * Nothing is stored per point — the numbers below were never written down.
 *
 * **Attributable, not faithful.** Every point is solved under TODAY'S workload
 * and traffic factor, not the ones in force when the edit was made. So a
 * difference between two points is a difference in the DESIGN, which is the
 * question worth answering — and it means dragging the traffic slider re-ranks
 * the whole history at once: at 1× the queue bought nothing, at 8× it is the
 * only reason this survives. A faithful reading would show a number you cannot
 * reproduce by looking at the board, because the slider has moved since.
 */

/**
 * How many points fit before this stops being legible.
 *
 * Announced rather than silent when it bites — see the header below. A strip
 * that quietly drops the first eighty edits reads as a complete history, and
 * being wrong about how far back you can see is worse than being told.
 */
const MAX_POINTS = 24;

/** Bars are relative to the tallest in view, with a floor so zero is visible. */
const MIN_BAR_PERCENT = 4;

interface TimelinePoint {
  /** Index into the log; `-1` is the design before any command. */
  cursor: number;
  label: string;
  p99: number;
  errorRate: number;
}

interface PointBarProps {
  point: TimelinePoint;
  heightPercent: number;
  isCurrent: boolean;
  isPinned: boolean;
  /** Ahead of the cursor: a future that was undone rather than a past. */
  isRedoable: boolean;
  onPin: (cursor: number) => void;
}

export function HistoryTimeline() {
  const { components, version: registryVersion } = useRegistry();
  const base = useDesign((state) => state.base);
  const history = useDesign((state) => state.history);
  const cursor = useDesign((state) => state.cursor);
  // The CURRENT design's resolved workload, reused for every historical point
  // rather than re-resolved per point. Sound only because `scenarioId` is
  // invariant across a document's whole history — no command reads or writes
  // it, and `designAt` always starts from `base` or a snapshot, both designs
  // carrying the same one `base` does. If a future command ever changes
  // `scenarioId`, this stops being true and each point needs its own
  // resolution again — `workloadForSolve(scenarioFor(design.scenarioId),
  // storeWorkload)` per point, the way this used to work.
  const { workload } = useSolveInput();

  const interaction = useInteractionStore();
  const trafficFactor = useInteraction((state) => state.trafficFactor);
  const comparisonCursor = useInteraction((state) => state.comparisonCursor);

  /*
   * The traffic slider drives the board at 60Hz and this at whatever React has
   * left over. Measured before it was written: a solve is ~1.7ms at 31 nodes,
   * so re-solving 24 points per frame of a drag is ~800ms of work per second —
   * and no cache helps, because `trafficFactor` is part of the key and every
   * frame is a genuine miss.
   *
   * `useDeferredValue` rather than a timeout: the board stays live, this
   * catches up when the main thread is idle, and there is no interval to tune
   * or to leak.
   */
  const settledTraffic = useDeferredValue(trafficFactor);
  const isCatchingUp = settledTraffic !== trafficFactor;

  // One cache per mount, so opening a different design does not answer from the
  // last one's history.
  const [cache] = useState(() => createSolveCache(components));

  const points = useMemo<TimelinePoint[]>(() => {
    // Every entry, not just those behind the cursor: after an undo the redone
    // future is still real and still worth seeing, with the cursor marking
    // where the document actually stands.
    const cursors = Array.from({ length: history.length + 1 }, (_, index) => index - 1).slice(
      -MAX_POINTS,
    );

    return cursors.map((pointCursor) => {
      const design = designAt({ base, history }, pointCursor);
      const solution = cache.solve({
        design,
        workload,
        registryVersion: registryVersion,
        trafficFactor: settledTraffic,
      });

      return {
        cursor: pointCursor,
        label: pointCursor === -1 ? "opened" : (history[pointCursor]?.label ?? "edit"),
        p99: solution.system.p99,
        errorRate: solution.system.errorRate,
      };
    });
  }, [base, history, workload, settledTraffic, cache, registryVersion]);

  const tallest = Math.max(...points.map((point) => point.p99), 1);
  const hidden = history.length + 1 - points.length;

  // The header states where the document actually stands, and holds still while
  // you sweep across the strip — the hovered point is the tooltip's job, and a
  // header that followed the pointer would flicker through six labels on the
  // way to the one you wanted.
  const reading = points.find((point) => point.cursor === cursor);

  const pin = (targetCursor: number) => {
    // The current point against itself is always "no change" — every number
    // and the structural diff both agree on that before you click, so there is
    // nothing a comparison could tell you. Left alone, `reading`'s label and
    // the popover's trigger say the identical thing beside each other for no
    // reason: "changed edge mode" next to "changed edge mode".
    if (targetCursor === cursor) return;

    // Clicking the pinned point clears it. A comparison you cannot put down is
    // a mode, and this is a question.
    interaction
      .getState()
      .setComparisonCursor(comparisonCursor === targetCursor ? undefined : targetCursor);
  };

  return (
    <section className="history-timeline flex flex-col gap-1 border-t border-border bg-card px-4 py-2">
      <header className="flex flex-col gap-1">
        {/* A section label above its own row, matching "Where it gives way"
            and "Compared with X" — everything else here answers to it, so it
            reads as a heading rather than as one more item sharing the row
            with the reading and the numbers it used to run into. */}
        <span className="text-sm tracking-wide text-muted-foreground uppercase">Timeline</span>

        <div className="flex items-baseline gap-3 text-sm text-muted-foreground">
          {hidden > 0 && (
            <span className="shrink-0 text-muted-foreground/70">
              {`last ${points.length.toString()} of ${(history.length + 1).toString()}`}
            </span>
          )}

          {reading && (
            <span className="min-w-0 truncate text-foreground">
              {/* One label or two joined by an arrow, never both side by
                  side. "scaled to 2" pinned beside "scaled to 3" current used
                  to read as the same word twice — both come from the
                  timeline's own generic edit vocabulary — so the pin is
                  folded into this span's own reading instead of sitting
                  beside it as a second one. Unpinned, this is exactly the
                  plain label it always was. */}
              {comparisonCursor === undefined ? (
                reading.label
              ) : (
                <DesignDiff currentLabel={reading.label} />
              )}
              <span className="ml-2 font-mono text-muted-foreground">
                {formatLatency(reading.p99)}
              </span>
              <span
                className={cn(
                  "ml-2 font-mono",
                  reading.errorRate >= ERROR_FLOOR ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {`${formatErrorRate(reading.errorRate)} errors`}
              </span>
              {/* Right beside the reading it qualifies, not pinned to the far
                  edge — "5.1% errors @ 1.5×" is one sentence about one point,
                  and the gap that used to separate them read as if the
                  traffic factor were a fact about the whole strip rather than
                  about this number. Says what the numbers are answers to,
                  because they are not the numbers the board showed at the
                  time. */}
              <span className="ml-2 font-mono text-muted-foreground/70">
                {`@ ${settledTraffic.toFixed(2).replace(/\.?0+$/, "")}×`}
                {isCatchingUp && " …"}
              </span>
            </span>
          )}

          {/* The same reading, unpinned from a point — reachable only when
              `reading` itself is not: the cursor sits behind the
              `MAX_POINTS` window this strip can show, so there is no label to
              be beside. A pin still needs somewhere to show itself here, with
              no current label to join it to. */}
          {!reading && (
            <>
              <DesignDiff />
              <span className="ml-auto shrink-0 font-mono text-muted-foreground/70">
                {`@ ${settledTraffic.toFixed(2).replace(/\.?0+$/, "")}×`}
                {isCatchingUp && " …"}
              </span>
            </>
          )}
        </div>
      </header>

      {history.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground/70">
          Nothing yet. Change something and this fills in — every edit becomes a point you can
          compare the design against.
        </p>
      ) : (
        <TooltipProvider delay={120}>
          <div className={cn("flex items-end gap-1", isCatchingUp && "opacity-60")}>
            {points.map((point) => (
              <PointBar
                key={point.cursor}
                point={point}
                heightPercent={Math.max(MIN_BAR_PERCENT, (point.p99 / tallest) * 100)}
                isCurrent={point.cursor === cursor}
                isPinned={point.cursor === comparisonCursor}
                isRedoable={point.cursor > cursor}
                onPin={pin}
              />
            ))}
          </div>
        </TooltipProvider>
      )}
    </section>
  );
}

/**
 * The error track's fill.
 *
 * Nothing below the 1% floor, which is the threshold the traffic bar already
 * uses: a healthy system carries a baseline error rate, and a track glowing
 * faintly red forever is the nagging `docs/DESIGN.md` rules out. Above it the
 * mix ramps from a quarter to full, so "some" and "everything" are different
 * shades rather than both simply red.
 */
const errorFill = (errorRate: number): string =>
  errorRate < ERROR_FLOOR
    ? "var(--border)"
    : `color-mix(in oklab, var(--destructive) ${(25 + 75 * Math.min(1, errorRate)).toFixed(0)}%, transparent)`;

function PointBar({ point, heightPercent, isCurrent, isPinned, isRedoable, onPin }: PointBarProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        // `render` rather than wrapping, so the trigger IS the button instead
        // of nesting one inside another.
        render={
          <button
            type="button"
            onClick={() => {
              onPin(point.cursor);
            }}
            aria-label={`Compare against ${point.label}`}
            aria-pressed={isPinned}
          />
        }
        className={cn(
          "group flex w-3 shrink-0 cursor-pointer flex-col gap-px rounded-sm",
          // A point ahead of the cursor is a future you stepped back from.
          // Still real, still solvable, and not where the document stands.
          isRedoable && "opacity-40",
          isPinned && "ring-1 ring-foreground",
        )}
      >
        {/* p99, relative to the tallest in view. */}
        <span className="flex h-9 w-full items-end">
          <span
            style={{ height: `${heightPercent.toString()}%` }}
            className="w-full rounded-t-sm bg-primary/40 transition-colors group-hover:bg-primary/80"
          />
        </span>

        {/* Errors, on their own track. The 8× reading is what moved this off
            the p99 bar's fill: latency crept 343→200 across a session where the
            error rate went 69% → 100% → 0.1%, so height alone was encoding the
            weaker signal and colour was already spoken for. */}
        <span
          style={{ backgroundColor: errorFill(point.errorRate) }}
          className="h-1 w-full rounded-sm"
        />

        {/* Which one is "now". A mark rather than a fill, because fill already
            means health — and when the two shared it, `twMerge` resolved the
            conflict in favour of the current point, so the one bar you most
            need to see failing was the only one that could not go red. */}
        <span className={cn("h-0.5 w-full rounded-full", isCurrent && "bg-foreground")} />
      </TooltipTrigger>

      <TooltipContent side="top" className="flex-col items-start gap-0.5">
        <span className="font-medium">{point.label}</span>
        <span className="font-mono opacity-80">
          {`${formatLatency(point.p99)} · ${formatErrorRate(point.errorRate)} errors`}
        </span>
      </TooltipContent>
    </Tooltip>
  );
}
