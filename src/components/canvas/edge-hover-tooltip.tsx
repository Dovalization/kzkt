"use client";

import { type RefObject } from "react";

import { Eye, Pencil } from "lucide-react";

import { type FlowTrack, flowTracksOf } from "@/board/edge-marks";
import { Tooltip, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import { edgeById } from "@/design/lookup";
import { trackLevel } from "@/render/edge-layer";
import { borderTone, textTone, TRACK_COLOUR } from "@/shared/lib/colours";
import { formatErrorRate, formatRps } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";
import { writeSegmentIdsFrom } from "@/simulation/workload";

import { useInteraction } from "./interaction-provider";
import { useSolution, useSolvedDesign, useSolveInput } from "./solution-provider";

interface EdgeHoverTooltipProps {
  /** The board's host, for turning a host-relative rect into a client one. */
  hostRef: RefObject<HTMLElement | null>;
}

/**
 * What a degraded or failing track adds beyond its colour, in the order it
 * gets worse. Healthy has no entry — the same absence-is-the-encoding rule the
 * marks use, and the reason this stays one line: the green rate already says
 * "fine," and a "keeping up" sentence under every healthy track was the whole
 * complaint the first version of this panel drew.
 */
const LEVEL_DETAIL: Partial<Record<ReturnType<typeof trackLevel>, (track: FlowTrack) => string>> = {
  degraded: (track) => `retrying, ${track.amplifying.toFixed(2)}×`,
  failing: (track) => `${formatErrorRate(track.losing)} lost`,
};

/**
 * What an edge's tracks mean, on hover.
 *
 * The board draws a track only when traffic is moving and colours it by health,
 * which is exactly the sentence a reader cannot get without opening the
 * inspector and reading the blended, edge-wide numbers off it —
 * `state.bySegment` has always had this broken out by kind, `flowTracksOf`
 * already does the per-kind reduction for the render loop, and until now
 * nothing on the board surfaced it. `interaction-store` carried an unread
 * `edge` hover for exactly this reason: "the hit test already distinguishes
 * them and a tooltip is the obvious next reader."
 *
 * Worst track wins the border, the same precedence the node badge row and the
 * headline p99 use — a reader glancing at the border colour should not have to
 * read every row to learn whether anything here is actually wrong.
 *
 * Same exception to "the frame is not over the canvas" that `EdgeStatusTooltip` and
 * `StatusBadgeTooltip` already spend: one element, anchored to a screen point
 * snapshotted on hover rather than tracked live, alive only while hovering.
 * `CLAUDE.md` names the test; `hover-target.ts` records what point this one
 * uses and why.
 */
export function EdgeHoverTooltip({ hostRef }: EdgeHoverTooltipProps) {
  const hovered = useInteraction((state) => state.hovered);
  const design = useSolvedDesign();
  const solution = useSolution();
  // The workload paired with `solution`, not a fresh subscription — the same
  // reason `useSolvedDesign` exists rather than reading the live store: a track
  // computed from one and coloured by the other could disagree mid-edit.
  const { workload } = useSolveInput();

  if (hovered?.kind !== "edge") return null;

  // Gone between the hover and this render — a delete, most often.
  const edge = edgeById(design, hovered.id);
  const state = solution.edges[hovered.id];
  if (!edge || !state) return null;

  // The same gate `renderEdges` checks before it draws a single dash: the
  // single-segment branch of `flowTracksOf` reports one track unconditionally,
  // since it has no `bySegment` breakdown to find zero traffic in. Without
  // this, an idle single-segment edge would raise a panel for a track nothing
  // drew.
  if (state.attemptedRps <= 0) return null;

  // `attemptedRps > 0` above guarantees at least one kind's sum is positive —
  // every segment is either a read or a write, so the two kinds partition the
  // total rather than merely bounding it.
  const tracks = flowTracksOf(state, writeSegmentIdsFrom(workload));

  const worst = tracks.reduce<ReturnType<typeof trackLevel>>(
    (level, track) => worseOf(level, trackLevel(track)),
    "healthy",
  );

  const { screen } = hovered;
  const anchor = {
    getBoundingClientRect: () => {
      const bounds = hostRef.current?.getBoundingClientRect();

      return new DOMRect(
        (bounds?.left ?? 0) + screen.minX,
        (bounds?.top ?? 0) + screen.minY,
        screen.maxX - screen.minX,
        screen.maxY - screen.minY,
      );
    },
  };

  return (
    <TooltipProvider>
      <Tooltip open>
        <TooltipContent
          anchor={anchor}
          disableAnchorTracking
          // Above, the same reasoning `EdgeStatusTooltip` gives: both discs sit on
          // a bow that hangs below the chord, and this anchors to that same
          // apex, so below would cover the gap between the two nodes the edge
          // runs between — the one part of the board a reader is using to see
          // what the panel is about.
          side="top"
          sideOffset={6}
          align="center"
          className={cn(
            "w-64 max-w-none flex-col items-stretch gap-0 border bg-popover p-0 text-popover-foreground shadow-lg",
            borderTone({ tone: TRACK_COLOUR[worst] }),
          )}
          arrowClassName="hidden"
        >
          {tracks.map((track) => (
            <TrackRow key={track.kind} track={track} />
          ))}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** Failing beats degraded beats healthy — the same ranking `trackColour` draws with. */
const worseOf = (
  left: ReturnType<typeof trackLevel>,
  right: ReturnType<typeof trackLevel>,
): ReturnType<typeof trackLevel> => {
  const rank: Record<ReturnType<typeof trackLevel>, number> = {
    healthy: 0,
    degraded: 1,
    failing: 2,
  };
  return rank[right] > rank[left] ? right : left;
};

function TrackRow({ track }: { track: FlowTrack }) {
  const level = trackLevel(track);
  const colour = textTone({ tone: TRACK_COLOUR[level] });
  const detail = LEVEL_DETAIL[level]?.(track);

  // Eye for a read, pencil for a write — the same shorthand a file browser
  // uses for view versus edit, and faster to place than the weave the curve
  // itself draws. The word right next to it is what disambiguates on the
  // canvas; here the icon only has to repeat what the word already says.
  const Icon = track.kind === "write" ? Pencil : Eye;

  return (
    <span className="flex items-center gap-2 px-3 py-1.5 text-sm">
      <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="font-semibold capitalize">
        {track.kind === "write" ? "Writes" : "Reads"}
      </span>
      {detail && <span className="text-xs text-muted-foreground">{detail}</span>}
      <span className={cn("ml-auto font-mono tabular-nums", colour)}>
        {formatRps(track.attemptedRps)} rps
      </span>
    </span>
  );
}
