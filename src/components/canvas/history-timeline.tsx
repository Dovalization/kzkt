"use client";

import { useDeferredValue, useMemo, useState } from "react";

import { cva } from "class-variance-authority";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { designAt } from "@/design/store";
import { ERROR_FLOOR, formatErrorRate, formatLatency } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";
import { createSolveCache } from "@/simulation/cache";

import { DesignDiff } from "./design-diff";
import { useDesign } from "./design-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { components, registryVersion } from "./registry";
import { useSolveInput } from "./solution-provider";

/**
 * How a number moved while you were editing.
 *
 * `docs/DESIGN.md` item 4, and the payoff for keeping a command log at all:
 * every point in it is a design the log can reconstruct, and `solve()` is pure,
 * so re-deriving one is exact rather than remembered. Nothing is stored per
 * point — the numbers below were never written down.
 *
 * **Undo presses are points too, and that is deliberate.** Phase 15 made the log
 * append-only, so an undo is an entry carrying an inverse rather than a cursor
 * stepping back over entries that stay in the array. The consequence here is
 * that the strip stopped having a future in it — no dimmed bars ahead of where
 * you are — and grew reversals in their place, which are past. They are worth
 * showing rather than filtering: the design at one is a real design, it is
 * pinnable and comparable like any other, and hiding them would break the
 * one thing this strip promises, that a bar is somewhere the document has been.
 * What they get is their own fill, so a press is not mistaken for an edit.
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
 *
 * Reversals count against it, so a long stretch of undo and redo can push real
 * edits out of the window. Left that way on purpose: the alternative is a
 * window that counts some entries and not others, which makes "last 24 of 60"
 * a sentence nobody can check.
 */
const MAX_POINTS = 24;

/** Bars are relative to the tallest in view, with a floor so zero is visible. */
const MIN_BAR_PERCENT = 4;

interface TimelinePoint {
  /** Position in the log; `0` is the design before any command. */
  logPosition: number;
  label: string;
  /**
   * This point exists because someone pressed undo or redo, rather than because
   * they changed something. Read off `undoesLogPosition` — the field that makes
   * an entry say so, instead of the strip inferring it from a label prefix.
   */
  isReversal: boolean;
  p99: number;
  errorRate: number;
}

interface PointBarProps {
  point: TimelinePoint;
  heightPercent: number;
  isCurrent: boolean;
  isPinned: boolean;
  onPin: (logPosition: number) => void;
}

export function HistoryTimeline() {
  const base = useDesign((state) => state.base);
  const basePosition = useDesign((state) => state.basePosition);
  const history = useDesign((state) => state.history);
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
  const comparisonPosition = useInteraction((state) => state.comparisonPosition);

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

  const tip = basePosition + history.length;

  const points = useMemo<TimelinePoint[]>(() => {
    // `basePosition` through the tip — the window this store holds, which for a
    // design with a long persisted log starts partway through the document
    // rather than at its beginning. An undo is an entry like any other, so the
    // strip has no future in it to dim: every point is somewhere the document
    // has actually been, in the order it went there.
    const positions = Array.from(
      { length: history.length + 1 },
      (_, index) => basePosition + index,
    ).slice(-MAX_POINTS);

    return positions.map((logPosition) => {
      const design = designAt({ base, basePosition, history }, logPosition);
      const entry = history[logPosition - basePosition - 1];
      const solution = cache.solve({
        design,
        workload,
        registryVersion: registryVersion,
        trafficFactor: settledTraffic,
      });

      return {
        logPosition,
        // "opened" is the earliest point this store can reconstruct, which is
        // where the WINDOW starts. For a seeded design that is not where the
        // document started, and calling it "opened" is the honest reading: it
        // is the design as it stood when you opened the page.
        label: logPosition === basePosition ? "opened" : (entry?.label ?? "edit"),
        isReversal: entry?.undoesLogPosition !== undefined,
        p99: solution.system.p99,
        errorRate: solution.system.errorRate,
      };
    });
  }, [base, basePosition, history, workload, settledTraffic, cache]);

  const tallest = Math.max(...points.map((point) => point.p99), 1);
  const hidden = history.length + 1 - points.length;

  // Where the document stands, which is the tip and nowhere else — the window
  // takes the tail, so the tip is always in it. It holds still while you sweep
  // across the strip: the hovered point is the tooltip's job, and a header that
  // followed the pointer would flicker through six labels on the way to the one
  // you wanted.
  const reading = points[points.length - 1];

  const pin = (targetPosition: number) => {
    // The current point against itself is always "no change" — every number
    // and the structural diff both agree on that before you click, so there is
    // nothing a comparison could tell you. Left alone, `reading`'s label and
    // the popover's trigger say the identical thing beside each other for no
    // reason: "changed edge mode" next to "changed edge mode".
    if (targetPosition === tip) return;

    // Clicking the pinned point clears it. A comparison you cannot put down is
    // a mode, and this is a question.
    interaction
      .getState()
      .setComparisonPosition(comparisonPosition === targetPosition ? undefined : targetPosition);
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
            <span className="shrink-0 text-muted-foreground-subtle">
              {`last ${points.length.toString()} of ${(history.length + 1).toString()}`}
            </span>
          )}

          {/* Guarded for the compiler rather than for a state this can reach:
              there is always a point `0`, so the tail always has a last
              element. */}
          {reading && (
            <span className="min-w-0 truncate text-foreground">
              {/* One label or two joined by an arrow, never both side by
                  side. "scaled to 2" pinned beside "scaled to 3" current used
                  to read as the same word twice — both come from the
                  timeline's own generic edit vocabulary — so the pin is
                  folded into this span's own reading instead of sitting
                  beside it as a second one. Unpinned, this is exactly the
                  plain label it always was. */}
              {comparisonPosition === undefined ? (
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
              <span className="ml-2 font-mono text-muted-foreground-subtle">
                {`@ ${settledTraffic.toFixed(2).replace(/\.?0+$/, "")}×`}
                {isCatchingUp && " …"}
              </span>
            </span>
          )}
        </div>
      </header>

      {history.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground-subtle">
          Nothing yet. Change something and this fills in — every edit becomes a point you can
          compare the design against.
        </p>
      ) : (
        <TooltipProvider delay={120}>
          <div className={cn("flex items-end gap-1", isCatchingUp && "opacity-60")}>
            {points.map((point) => (
              <PointBar
                key={point.logPosition}
                point={point}
                heightPercent={Math.max(MIN_BAR_PERCENT, (point.p99 / tallest) * 100)}
                isCurrent={point.logPosition === tip}
                isPinned={point.logPosition === comparisonPosition}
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
 * faintly red forever is the nagging `docs/DESIGN.md` rules out. Above it,
 * "some" and "everything" are different shades rather than both simply red.
 *
 * Four steps rather than a continuous mix, and the change is honesty as much as
 * tidiness. This used to compute a percentage per point -- 25 + 75x the rate --
 * which encodes a precision nobody can read back off a one-pixel bar, on a tool
 * whose stated claim is that it cannot tell twelve instances from fourteen. A
 * reader can tell four shades apart; they cannot tell 61% from 67%.
 *
 * Tailwind's opacity modifier compiles to the same `color-mix(in oklab, ...)`
 * this built by hand, so nothing about the rendering changed except that the
 * value now comes from the theme rather than from a template string.
 */
const errorFill = cva("h-1 w-full rounded-sm", {
  variants: {
    level: {
      none: "bg-border",
      some: "bg-destructive/40",
      many: "bg-destructive/70",
      most: "bg-destructive",
    },
  },
});

/** Which step a rate falls in. The floor is `ERROR_FLOOR`, shared with the header. */
const errorLevel = (errorRate: number): "none" | "some" | "many" | "most" => {
  if (errorRate < ERROR_FLOOR) return "none";
  if (errorRate < 0.25) return "some";
  if (errorRate < 0.75) return "many";
  return "most";
};

function PointBar({ point, heightPercent, isCurrent, isPinned, onPin }: PointBarProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        // `render` rather than wrapping, so the trigger IS the button instead
        // of nesting one inside another.
        render={
          <button
            type="button"
            onClick={() => {
              onPin(point.logPosition);
            }}
            aria-label={`Compare against ${point.label}`}
            aria-pressed={isPinned}
          />
        }
        className={cn(
          "group flex w-3 shrink-0 cursor-pointer flex-col gap-px rounded-sm",
          isPinned && "ring-1 ring-foreground",
        )}
      >
        {/* p99, relative to the tallest in view — and in the one channel undo
            entries left free. Height is p99 and the track below is errors, so
            an undo cannot be told from an edit by either; the fill was
            decorative, and it is the channel the removed redoable-dimming
            vacated. Muted rather than dimmed, because a reversal at the tip IS
            where the document stands and fading the current point would say
            the opposite. */}
        <span className="flex h-9 w-full items-end">
          <span
            style={{ height: `${heightPercent.toString()}%` }}
            className={cn(
              "w-full rounded-t-sm transition-colors",
              point.isReversal
                ? "bg-muted-foreground/25 group-hover:bg-muted-foreground/50"
                : "bg-primary/40 group-hover:bg-primary/80",
            )}
          />
        </span>

        {/* Errors, on their own track. The 8× reading is what moved this off
            the p99 bar's fill: latency crept 343→200 across a session where the
            error rate went 69% → 100% → 0.1%, so height alone was encoding the
            weaker signal and colour was already spoken for. */}
        <span className={errorFill({ level: errorLevel(point.errorRate) })} />

        {/* Which one is "now" — always the rightmost since the log became
            append-only, so this marks a convention rather than tracking a
            cursor that moves. Still drawn: "the strip is chronological and
            right-anchored" is something a reader has to be told once, and the
            pin ring is the only other mark competing for the answer. A mark
            rather than a fill, because fill is spoken for above — and when the
            two shared it, `twMerge` resolved the conflict in favour of the
            current point, so the one bar you most need to see failing was the
            only one that could not go red. */}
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
