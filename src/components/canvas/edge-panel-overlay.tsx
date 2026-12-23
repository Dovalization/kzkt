"use client";

import { type ReactNode, type RefObject } from "react";

import { getEdgeDisplayName } from "kzkt/design/display-name";
import { getEdge } from "kzkt/design/lookup";
import { buildWorstFindingBySubject } from "kzkt/simulation/rules/findings-pipeline";
import { toWriteRequestClassIds } from "kzkt/simulation/workload";
import { Hourglass, Quote, RotateCwFadingClock } from "lucide-react";

import {
  buildEdgeAnnotations,
  type EdgeBadgeKind,
  type FlowTrack,
  getFlowTracks,
} from "@/board/edge-badges";
import { type EdgeStatus, getEdgeStatus } from "@/board/edge-cause";
import { buildEdgeDeclarationRows, type EdgeDeclarationRow } from "@/board/edge-declaration";
import { RequestClassKindTag } from "@/components/ui/request-class-kind-tag";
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
import { FixAction } from "./fix-action";
import { MarkTooltip } from "./hover-panel";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { components, rules } from "./registry";
import { useSolution, useSolvedDesign, useSolveInput } from "./solution-provider";
import { StatusIcon } from "./status-icon";

import type { Finding } from "kzkt/simulation/output";

interface EdgeOverlayPanelProps {
  /** The board's host, for turning a host-relative rect into a client one. */
  hostRef: RefObject<HTMLElement | null>;
}

/**
 * What a retrying or failing track adds beyond its colour, in the order it
 * gets worse. Healthy has no entry — the same absence-is-the-encoding rule the
 * marks use, and the reason this stays one line: the plain rate already says
 * "fine," and a "keeping up" sentence under every healthy track was the whole
 * complaint the first version of this panel drew.
 */
const STATUS_DETAIL: Partial<Record<EdgeStatus, (track: FlowTrack) => string>> = {
  retrying: (track) => `retrying, ${track.amplification.toFixed(2)}×`,
  failing: (track) => `${formatErrorRate(track.errorRate)} errors`,
};

/**
 * An edge that carries nothing has no track to describe, so it has no panel. The icon of a label
 * that did not fit beside its edge is the one mark that still says something.
 */
export const hasEdgePanel = (
  attemptedRps: number,
  badge: EdgeBadgeKind | "label" | undefined,
): boolean => attemptedRps > 0 || badge === "label";

/**
 * What an edge is doing, and what it was told to do.
 *
 * The border has the colour of the edge's dashes, or of a finding that is worse.
 *
 * One panel carries the declaration of the edge too, because two panels about one edge end up
 * disagreeing, and HTML and canvas cannot be layered against each other.
 *
 * Same exception to "the frame is not over the canvas" that `StatusBadgeTooltip` spends: one element,
 * anchored to a screen point snapshotted on hover, alive only while hovering. `CLAUDE.md` names the
 * test; `hover-target.ts` records what point this one uses and why.
 */
export function EdgeOverlayPanel({ hostRef }: EdgeOverlayPanelProps) {
  const resting = useInteraction((state) => state.hovered);
  const kept = useInteraction((state) => state.kept);
  const interaction = useInteractionStore();
  const hovered = kept?.mark ?? resting;
  const design = useSolvedDesign();
  const { workload } = useSolveInput();
  // The declaration follows the selection, which is the signal for "this is the edge I am working on".
  // The panel lives only while hovering, so the screen anchor it was measured against is never stale.
  const selectedEdges = useInteraction((state) => state.selection.edges);
  const isEdgeHovered = hovered?.kind === "edge" || hovered?.kind === "edgeBadge";
  const hoveredEdgeId = isEdgeHovered ? hovered.edgeId : undefined;
  const isSelected = hoveredEdgeId !== undefined && selectedEdges.has(hoveredEdgeId);
  const content = useEdgePanelContent(hoveredEdgeId, {
    hoveredBadge: hovered?.kind === "edgeBadge" ? hovered.badge : undefined,
    isSelected,
  });

  // A disc and a line raise the same panel: one component, one ring, one subject.
  if (!isEdgeHovered || !content) return null;

  // A kept panel can be pressed, so it has the fix of the issue that it says.
  const { finding } = content;
  const rule = finding && rules.find((each) => each.id === finding.ruleId);
  const fix = kept && finding && rule?.fix !== undefined && (
    <div className="flex justify-end px-3 py-2">
      <FixAction finding={finding} rule={rule} />
    </div>
  );

  const keptPanel = kept && {
    name: getEdgeDisplayName(hovered.edgeId, design, components, workload.requestClasses),
    isFromKeyboard: kept.isFromKeyboard,
    onDismiss: () => {
      interaction.getState().setKept(undefined);
    },
  };

  return (
    <MarkTooltip
      hostRef={hostRef}
      screen={hovered.screen}
      tone={content.tone}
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
      side={hovered.panelSide}
      align="center"
      kept={keptPanel}
    >
      {content.body}
      {fix}
    </MarkTooltip>
  );
}

/** What the board's panel for an edge says, and the tone of its ring. */
export interface EdgePanelContent {
  tone: Tone;
  body: ReactNode;
  /** The worst issue of the edge, which the panel says first. */
  finding: Finding | undefined;
}

interface EdgePanelOptions {
  /** The disc that raised the panel, which decides whether the panel explains a mode or a label. */
  hoveredBadge?: EdgeBadgeKind | "label" | undefined;
  /** A selected edge also lists its declaration. */
  isSelected: boolean;
}

/**
 * The body of the board's panel for an edge, for the board's own panel and for the card by a
 * link's marker. `undefined` for an edge that the design does not hold, or that carries nothing.
 */
export function useEdgePanelContent(
  edgeId: string | undefined,
  { hoveredBadge, isSelected }: EdgePanelOptions,
): EdgePanelContent | undefined {
  const design = useSolvedDesign();
  const solution = useSolution();
  // The workload paired with `solution`, not a fresh subscription — the same
  // reason `useSolvedDesign` exists rather than reading the live store: a track
  // computed from one and coloured by the other could disagree mid-edit.
  const { workload } = useSolveInput();
  const requestClassLabels = new Map(
    workload.requestClasses.map((requestClass) => [requestClass.id, requestClass.label]),
  );
  const findings = useFindings();

  /*
   * A fixed face outranks a hover, and holds even when the pointer is
   * elsewhere: it was asked for, and a panel that vanished the moment you moved
   * toward it would be unreadable. A hover on the fixed edge itself collapses
   * into the same panel rather than raising a second one.
   */
  if (edgeId === undefined) return undefined;

  const modeMark =
    hoveredBadge === "async" || hoveredBadge === "awaited" ? hoveredBadge : undefined;
  // The icon of a label that did not fit beside its edge says that label in full.
  const isLabelIcon = hoveredBadge === "label";

  // Gone between the hover and this render — a delete, most often.
  const edge = getEdge(design, edgeId);
  const state = solution.edges[edgeId];
  if (!edge || !state) return undefined;

  // The same gate `renderEdges` checks before it draws a single dash: the
  // single-request-class branch of `getFlowTracks` reports one track unconditionally,
  // since it has no `byRequestClass` breakdown to find zero traffic in. Without
  // this, an idle single-request-class edge would raise a panel for a track nothing
  // drew.
  if (!hasEdgePanel(state.attemptedRps, hoveredBadge)) return undefined;

  // `attemptedRps > 0` here guarantees at least one kind's sum is positive —
  // every request class is either a read or a write, so the two kinds partition the
  // total rather than merely bounding it.
  const tracks =
    state.attemptedRps > 0 ? getFlowTracks(state, toWriteRequestClassIds(workload)) : [];

  const status = getEdgeStatus(state);

  /*
   * The ring answers for the WHOLE edge, findings included.
   *
   * Taking it from track health alone drew a green ring around a panel sitting
   * a few pixels from the red disc describing the same edge — the flow was fine
   * and a rule had still fired. The disc panel this absorbed keyed its ring on
   * the finding's severity for exactly that reason, so the merge had to keep
   * both halves rather than only the one this side already had.
   */
  const finding = buildWorstFindingBySubject(findings, "edge").get(edgeId);
  const tone =
    finding === undefined
      ? TRACK_COLOUR[status]
      : worseTone(TRACK_COLOUR[status], SEVERITY_COLOUR[finding.severity]);

  const declarationRows = buildEdgeDeclarationRows(
    edge,
    design.routes?.[edge.id],
    requestClassLabels,
  );
  const body = (
    <>
      {finding !== undefined && (
        <Verdict
          tone={SEVERITY_COLOUR[finding.severity]}
          icon={<StatusIcon severity={finding.severity} aria-hidden className="size-4" />}
          title={finding.title}
          // `message`, not `meaning`. The claim about THIS design is what a
          // hover is for; the texts that teach have a disclosure in the Issues
          // panel.
          body={finding.message}
        />
      )}

      {isLabelIcon &&
        buildEdgeAnnotations(edge).map((annotation) => (
          <Verdict
            key={annotation.key}
            tone={MODE_COLOUR}
            icon={<Quote aria-hidden className="size-4" />}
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
          title={modeMark === "awaited" ? "Awaited" : "Asynchronous"}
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

      {isSelected && <Declaration rows={declarationRows} />}
    </>
  );
  return { tone, body, finding };
}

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
  warning: 2,
  "status-shedding": 3,
  "status-saturated": 4,
  "status-down": 5,
};

const worseTone = (left: Tone, right: Tone): Tone =>
  TONE_RANK[right] > TONE_RANK[left] ? right : left;

function TrackRow({ track }: { track: FlowTrack }) {
  const status = getEdgeStatus(track);
  const colour = TEXT_TONE[TRACK_COLOUR[status]];
  const detail = STATUS_DETAIL[status]?.(track);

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
