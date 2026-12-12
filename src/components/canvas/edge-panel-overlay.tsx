"use client";

import { type ReactNode, type RefObject } from "react";

import { getEdge } from "kzkt/design/lookup";
import { buildWorstFindingBySubject } from "kzkt/simulation/rules/findings-pipeline";
import { toWriteRequestClassIds } from "kzkt/simulation/workload";
import { Hourglass, MessageSquareText, RotateCwFadingClock } from "lucide-react";

import { buildEdgeAnnotations, type FlowTrack, getFlowTracks } from "@/board/edge-badges";
import { buildEdgeDeclarationRows, type EdgeDeclarationRow } from "@/board/edge-declaration";
import { getTrackLevel } from "@/render/edge-layer";
import {
  MODE_COLOUR,
  SEVERITY_COLOUR,
  TEXT_TONE,
  type Tone,
  TRACK_COLOUR,
} from "@/shared/lib/colours";
import { formatErrorRate, formatRps } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { useFindings } from "./findings-provider";
import { MarkTooltip } from "./hover-panel";
import { RequestClassKindTag } from "./inspector/request-class-kind-tag";
import { useInteraction } from "./interaction-provider";
import { useSolution, useSolvedDesign, useSolveInput } from "./solution-provider";
import { StatusIcon } from "./status-icon";

interface EdgeOverlayPanelProps {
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
const LEVEL_DETAIL: Partial<
  Record<ReturnType<typeof getTrackLevel>, (track: FlowTrack) => string>
> = {
  degraded: (track) => `retrying, ${track.amplification.toFixed(2)}×`,
  failing: (track) => `${formatErrorRate(track.timeoutRate)} lost`,
};

/**
 * What an edge is doing, and what it was told to do.
 *
 * The board draws a track only when traffic is moving and colours it by health,
 * which is exactly the sentence a user cannot get without opening the
 * inspector and reading the blended, edge-wide numbers off it —
 * `state.byRequestClass` has always had this broken out by kind, `getFlowTracks`
 * already does the per-kind reduction for the render loop, and until now
 * nothing on the board surfaced it. `interaction-store` carried an unread
 * `edge` hover for exactly this reason: "the hit test already distinguishes
 * them and a tooltip is the obvious next reader."
 *
 * Worst track wins the border, the same precedence the node badge row and the
 * headline p99 use — a user glancing at the border colour should not have to
 * read every row to learn whether anything here is actually wrong.
 *
 * **It carries the edge's DECLARATION too, once a chip is clicked.** Those
 * were briefly two surfaces — this panel on hover, and a face drawn in Pixi on
 * click — and two panels about one edge is how they end up disagreeing. The
 * split was never about subject: what an edge is doing and what it was
 * configured to do are the two halves of one reading, and the second is what
 * explains the first. A merged panel also ends the z-order problem outright,
 * since HTML and canvas cannot be layered against each other.
 *
 * Same exception to "the frame is not over the canvas" that `StatusBadgeTooltip`
 * already spends: one element, anchored to a screen point snapshotted on hover
 * rather than tracked live, alive only while hovering — which is never while the
 * camera moves, since `viewport-controls` clears hover the moment a gesture
 * starts. `CLAUDE.md` names the test; `hover-target.ts` records what point this
 * one uses and why.
 */
export function EdgeOverlayPanel({ hostRef }: EdgeOverlayPanelProps) {
  const hovered = useInteraction((state) => state.hovered);
  /*
   * SELECTION, not a fixed side of its own.
   *
   * The declaration used to open by clicking a chip on the board, and the chip
   * is gone (Phase 44). Selection is the signal that already
   * exists for "this is the edge I am working on", it is what clicking the line
   * or a disc already sets, and it puts the same edge under the inspector — so
   * reading the declaration and editing it are one gesture rather than two.
   *
   * The panel still lives only while hovering, so the screen anchor it was
   * measured against is never stale. That is what keeps it inside `CLAUDE.md`'s
   * test for HTML over the canvas, which a fixed panel had to bend.
   */
  const selectedEdges = useInteraction((state) => state.selection.edges);
  const design = useSolvedDesign();
  const solution = useSolution();
  // The workload paired with `solution`, not a fresh subscription — the same
  // reason `useSolvedDesign` exists rather than reading the live store: a track
  // computed from one and coloured by the other could disagree mid-edit.
  const { workload } = useSolveInput();
  const findings = useFindings();

  /*
   * A fixed face outranks a hover, and holds even when the pointer is
   * elsewhere: it was asked for, and a panel that vanished the moment you moved
   * toward it would be unreadable. A hover on the fixed edge itself collapses
   * into the same panel rather than raising a second one.
   */
  /*
   * A disc and a line raise the SAME panel.
   *
   * A separate `EdgeStatusTooltip` used to answer for the discs and this for
   * the line, which meant two panels about one edge that could disagree about
   * its tone — and did: this one keyed its ring on track health alone and drew
   * green beside a red disc. One component, one ring, one subject.
   */
  if (hovered?.kind !== "edge" && hovered?.kind !== "edgeBadge") return null;
  const subject = { edgeId: hovered.edgeId, screen: hovered.screen, side: hovered.panelSide };
  const isSelected = selectedEdges.has(subject.edgeId);
  /*
   * The async explainer is PULL and the finding is PUSH, so they appear on
   * different terms. A finding shows however you reached the edge — it is a
   * verdict, and a user pointing anywhere at a failing edge should be told.
   * Asynchrony shows only when you point at the disc that means it, because the
   * line already draws it broken and `mode async` is a row below; volunteering
   * a paragraph on every async edge is the nagging ADR-033 rules out.
   */
  const hoveredBadge = hovered.kind === "edgeBadge" ? hovered.badge : undefined;
  const modeMark =
    hoveredBadge === "async" || hoveredBadge === "awaited" ? hoveredBadge : undefined;
  // The icon of a label that did not fit beside its edge says that label in full.
  const isLabelIcon = hoveredBadge === "label";

  // Gone between the hover and this render — a delete, most often.
  const edge = getEdge(design, subject.edgeId);
  const state = solution.edges[subject.edgeId];
  if (!edge || !state) return null;

  // The same gate `renderEdges` checks before it draws a single dash: the
  // single-request-class branch of `getFlowTracks` reports one track unconditionally,
  // since it has no `byRequestClass` breakdown to find zero traffic in. Without
  // this, an idle single-request-class edge would raise a panel for a track nothing
  // drew.
  if (state.attemptedRps <= 0 && !isLabelIcon) return null;

  // `attemptedRps > 0` above guarantees at least one kind's sum is positive —
  // every request class is either a read or a write, so the two kinds partition the
  // total rather than merely bounding it.
  const tracks =
    state.attemptedRps > 0 ? getFlowTracks(state, toWriteRequestClassIds(workload)) : [];

  const worst = tracks.reduce<ReturnType<typeof getTrackLevel>>(
    (level, track) => worseTrack(level, getTrackLevel(track)),
    "healthy",
  );

  /*
   * The ring answers for the WHOLE edge, findings included.
   *
   * Taking it from track health alone drew a green ring around a panel sitting
   * a few pixels from the red disc describing the same edge — the flow was fine
   * and a rule had still fired. The disc panel this absorbed keyed its ring on
   * the finding's severity for exactly that reason, so the merge had to keep
   * both halves rather than only the one this side already had.
   */
  const finding = buildWorstFindingBySubject(findings, "edge").get(subject.edgeId);
  const tone =
    finding === undefined
      ? TRACK_COLOUR[worst]
      : worseTone(TRACK_COLOUR[worst], SEVERITY_COLOUR[finding.severity]);

  const { screen } = subject;
  return (
    <MarkTooltip
      hostRef={hostRef}
      screen={screen}
      tone={tone}
      // The declaration is a label/value table, which needs the wider shell —
      // `timeout` beside `none` wraps at `narrow`.
      width={isSelected ? "wide" : "narrow"}
      /*
       * From the edge's own geometry, not fixed.
       *
       * `top` was right while this was one or two rows and buried a whole card
       * once it grew to seven. The two nodes an edge connects sit at its ENDS,
       * so `getEdgePanelSide` opens the panel ACROSS the chord — beside a steep
       * edge, above a flat one — which is where the cards are not.
       */
      side={subject.side}
      align="center"
    >
      {finding !== undefined && (
        <Verdict
          tone={SEVERITY_COLOUR[finding.severity]}
          icon={<StatusIcon severity={finding.severity} aria-hidden className="size-4" />}
          title={finding.title}
          // `message`, not `explain`. The claim about THIS design is what a
          // hover is for; the paragraph that teaches is four lines long and the
          // Issues panel already has a disclosure for it.
          body={finding.message}
        />
      )}

      {isLabelIcon &&
        buildEdgeAnnotations(edge).map((annotation) => (
          <Verdict
            key={annotation.key}
            tone={MODE_COLOUR}
            icon={<MessageSquareText aria-hidden className="size-4" />}
            title={annotation.text}
          />
        ))}

      {modeMark !== undefined && edge.mode === "async" && (
        <Verdict
          tone={MODE_COLOUR}
          // The same icons `buildAsyncIcon` and `buildAwaitedIcon` draw on the board.
          icon={
            modeMark === "awaited" ? (
              <Hourglass aria-hidden className="size-4" />
            ) : (
              <RotateCwFadingClock aria-hidden className="size-4" />
            )
          }
          title={modeMark === "awaited" ? "Asynchronous, awaited" : "Asynchronous"}
          body={
            modeMark === "awaited"
              ? "The caller hands this off over a queue and then waits for the reply — so the caller waits on it exactly as it does on a synchronous call, and can be the thing the system's p99 is waiting on."
              : "The caller hands this off and does not wait, so the caller does not wait on it at all — and never on the critical path."
          }
        />
      )}

      {tracks.map((track) => (
        <TrackRow key={track.kind} track={track} />
      ))}

      {isSelected && (
        <Declaration rows={buildEdgeDeclarationRows(edge, design.routes?.[edge.id])} />
      )}
    </MarkTooltip>
  );
}

/** Failing beats degraded beats healthy — the same ranking `trackColour` draws with. */
const worseTrack = (
  left: ReturnType<typeof getTrackLevel>,
  right: ReturnType<typeof getTrackLevel>,
): ReturnType<typeof getTrackLevel> => {
  const rank: Record<ReturnType<typeof getTrackLevel>, number> = {
    healthy: 0,
    degraded: 1,
    failing: 2,
  };
  return rank[right] > rank[left] ? right : left;
};

/**
 * Every field the edge declares, including the ones it does not set.
 *
 * `timeout none` is the line the corpus's headline rules fire on, so absence is
 * a row here where on the chip it is silence — a user who clicked asked to be
 * told everything.
 */
/**
 * What a rule concluded, or what a mode means — the claim above the readings.
 *
 * First in the panel because it is the actionable line and the stable one:
 * everything below it moves with the traffic slider, and `node-badges.ts`
 * already orders its row the same way for the same reason.
 */
function Verdict({
  tone,
  icon,
  title,
  body,
}: {
  tone: Tone;
  icon: ReactNode;
  title: string;
  body?: string;
}) {
  return (
    <span className="flex items-start gap-2 border-b border-border/60 px-3 pt-2.5 pb-2">
      <span className={cn("mt-0.5 flex size-4 shrink-0 items-center", TEXT_TONE[tone])}>
        {icon}
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-medium text-foreground">{title}</span>
        {body !== undefined && (
          <span className="text-xs leading-relaxed text-muted-foreground">{body}</span>
        )}
      </span>
    </span>
  );
}

function Declaration({ rows }: { rows: EdgeDeclarationRow[] }) {
  return (
    <span className="flex flex-col border-t border-border/60 px-3 py-2">
      {rows.map((row) => (
        <span key={row.label} className="flex items-baseline gap-2 py-0.5 text-sm">
          {/*
            A spacer where a track row draws its icon, so both halves of the
            panel share one left column. Without it the declaration starts at
            the panel's inset while the flow rows start after their glyph, and
            the two sections read as two panels stacked.
          */}
          <span aria-hidden className="w-3.5 shrink-0" />
          <span className="text-muted-foreground">{row.label}</span>
          <span
            className={cn(
              "ml-auto font-mono",
              /*
                Dimmed unless the edge actually SETS it. A column of bright
                `none`s reads as five equally weighted facts and buries the one
                or two the author chose — the same absence-is-the-encoding rule
                the marks follow. The hazard is the exception, because a retry
                with no timeout is a fact rather than a default.
              */
              row.isHazard
                ? TEXT_TONE[SEVERITY_COLOUR.warn]
                : row.isDeclared
                  ? "text-foreground"
                  : "text-muted-foreground-subtle",
            )}
          >
            {row.value}
          </span>
        </span>
      ))}
    </span>
  );
}

/**
 * Whichever of two tones is worse, by the ranking the board already paints
 * with — the same precedence a node's badge row and the headline p99 use.
 */
const TONE_RANK: Record<Tone, number> = {
  "status-idle": 0,
  "status-healthy": 0,
  warning: 2,
  "status-shedding": 3,
  "status-saturated": 4,
  "status-down": 5,
};

const worseTone = (left: Tone, right: Tone): Tone =>
  TONE_RANK[right] > TONE_RANK[left] ? right : left;

function TrackRow({ track }: { track: FlowTrack }) {
  const level = getTrackLevel(track);
  const colour = TEXT_TONE[TRACK_COLOUR[level]];
  const detail = LEVEL_DETAIL[level]?.(track);

  // R for a read, W for a write: faster to place than the weave the curve
  // itself draws. The word right next to it is what disambiguates on the
  // canvas; here the tag only has to repeat what the word already says.

  return (
    <span className="flex items-center gap-2 px-3 py-1.5 text-sm">
      <RequestClassKindTag kind={track.kind} className="text-muted-foreground" />
      <span className="font-medium capitalize">{track.kind === "write" ? "Writes" : "Reads"}</span>
      {detail && <span className="text-xs text-muted-foreground">{detail}</span>}
      <span className={cn("ml-auto font-mono", colour)}>{formatRps(track.attemptedRps)} rps</span>
    </span>
  );
}
