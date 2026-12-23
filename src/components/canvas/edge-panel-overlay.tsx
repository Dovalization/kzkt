"use client";

import { type ReactNode, type RefObject } from "react";

import { getEdgeDisplayName } from "kzkt/design/display-name";
import { getEdge } from "kzkt/design/lookup";
import { buildWorstFindingBySubject } from "kzkt/simulation/rules/findings-pipeline";
import { Hourglass, Quote, RotateCwFadingClock } from "lucide-react";

import { buildEdgeAnnotations, type EdgeBadgeKind } from "@/board/edge-badges";
import { PanelCardBody, PanelCardHeader, PanelCardTitle } from "@/components/ui/panel";
import { MODE_COLOUR, SEVERITY_COLOUR, TEXT_TONE, type Tone } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { EdgeCardBody } from "./edge-card";
import { findFocusForSelection } from "./find-selection-actions";
import { useFindings } from "./findings-provider";
import { FixAction } from "./fix-action";
import { MarkTooltip } from "./hover-panel";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { components, rules } from "./registry";
import { useSolution, useSolvedDesign, useSolveInput } from "./solution-provider";
import { StatusIcon } from "./status-icon";

import type { Edge } from "kzkt/design/design";
import type { Finding } from "kzkt/simulation/output";

interface EdgeOverlayPanelProps {
  /** The board's host, for turning a host-relative rect into a client one. */
  hostRef: RefObject<HTMLElement | null>;
}

/** What the board's panel for an edge says, and the tone of its ring. */
interface EdgePanelContent {
  tone: Tone;
  body: ReactNode;
  /** The issue of the mark, where the panel is about it and can offer its fix. */
  finding: Finding | undefined;
}

interface ModeNoteProps {
  mode: "async" | "awaited";
}

/**
 * The line of an edge that carries nothing has no card to show. A mark beside it still says
 * something.
 */
export const hasEdgePanel = (
  attemptedRps: number,
  badge: EdgeBadgeKind | "label" | undefined,
): boolean => attemptedRps > 0 || badge !== undefined;

/**
 * What a line or a mark of an edge says: the edge's card for the line, the issue for an issue's
 * mark, the mode for a mode's mark.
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
  const isEdgeHovered = hovered?.kind === "edge" || hovered?.kind === "edgeBadge";
  const content = useEdgePanelContent(
    isEdgeHovered ? hovered.edgeId : undefined,
    hovered?.kind === "edgeBadge" ? hovered.badge : undefined,
  );

  // A disc and a line raise the same panel: one component, one ring, one subject.
  if (!isEdgeHovered || !content) return null;

  // A kept panel can be pressed, so it has the fix of the issue that it says.
  const { finding } = content;
  const rule = finding && rules.find((each) => each.id === finding.ruleId);
  const fix = kept && finding && rule?.fix !== undefined && (
    <div className="flex justify-end px-3 pb-3">
      <FixAction finding={finding} rule={rule} findFocusAfterApply={findFocusForSelection} />
    </div>
  );

  const badge = hovered.kind === "edgeBadge" ? hovered.badge : undefined;
  const isModeMark = badge === "async" || badge === "awaited";
  const edgeName = getEdgeDisplayName(hovered.edgeId, design, components, workload.requestClasses);
  const keptPanel = kept && {
    name: finding?.title ?? edgeName,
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
      width={isModeMark ? "narrow" : "wide"}
      /*
       * From the edge's own geometry, not fixed. The two nodes an edge connects sit at its ENDS, so
       * `getEdgePanelSide` opens the panel ACROSS the chord — beside a steep edge, above a flat
       * one — which is where the cards are not.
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

/** `undefined` for an edge that the design does not hold, or a line that carries nothing. */
const useEdgePanelContent = (
  edgeId: string | undefined,
  badge: EdgeBadgeKind | "label" | undefined,
): EdgePanelContent | undefined => {
  const design = useSolvedDesign();
  const solution = useSolution();
  const findings = useFindings();

  if (edgeId === undefined) return undefined;

  // Gone between the hover and this render — a delete, most often.
  const edge = getEdge(design, edgeId);
  const state = solution.edges[edgeId];
  if (!edge || !state) return undefined;
  if (!hasEdgePanel(state.attemptedRps, badge)) return undefined;

  if (badge === "finding") {
    const finding = buildWorstFindingBySubject(findings, "edge").get(edgeId);
    return finding && buildIssueContent(finding);
  }
  const isModeMark = badge === "async" || badge === "awaited";
  if (isModeMark && edge.mode === "async") {
    return { tone: "status-idle", body: <ModeNote mode={badge} />, finding: undefined };
  }

  const body = (
    <>
      <EdgeCardBody edge={edge} />
      {/* The icon of a label that did not fit beside its edge says that label in full. */}
      {badge === "label" && <Annotations edge={edge} />}
    </>
  );
  return { tone: "status-idle", body, finding: undefined };
};

const buildIssueContent = (finding: Finding): EdgePanelContent => {
  const tone = SEVERITY_COLOUR[finding.severity];
  const icon = <StatusIcon severity={finding.severity} aria-hidden />;
  const body = (
    <>
      <PanelCardHeader tone={tone} icon={icon}>
        <PanelCardTitle>{finding.title}</PanelCardTitle>
      </PanelCardHeader>
      {/* `message`, not `meaning`: the texts that teach are in the Issues panel. */}
      <PanelCardBody className="pb-2">
        <p className="text-muted-foreground">{finding.message}</p>
      </PanelCardBody>
    </>
  );

  return { tone, body, finding };
};

/** What a mode mark says, on a panel with no colour. */
function ModeNote({ mode }: ModeNoteProps) {
  // The same icons `buildAsyncIcon` and `buildAwaitedIcon` draw on the board.
  const Icon = mode === "awaited" ? Hourglass : RotateCwFadingClock;
  const title = mode === "awaited" ? "Awaited" : "Asynchronous";
  const sentence =
    mode === "awaited"
      ? "The caller hands this off over a queue and then waits for the reply — so the caller waits on it exactly as it does on a synchronous call, and can be the thing the system's p99 is waiting on."
      : "The caller hands this off and does not wait, so the caller does not wait on it at all — and never on the critical path.";

  return (
    <div className="flex flex-col gap-1 p-3">
      <p className="flex items-center gap-2 text-sm font-medium text-foreground">
        <Icon aria-hidden className={cn("size-4 shrink-0", TEXT_TONE[MODE_COLOUR])} />
        {title}
      </p>
      <p className="text-xs leading-relaxed text-muted-foreground">{sentence}</p>
    </div>
  );
}

function Annotations({ edge }: { edge: Edge }) {
  return (
    <ul className="flex flex-col gap-1 border-t border-border px-3 py-2">
      {buildEdgeAnnotations(edge).map((annotation) => (
        <li key={annotation.key} className="flex items-start gap-2 text-sm text-foreground">
          <Quote aria-hidden className={cn("mt-0.5 size-4 shrink-0", TEXT_TONE[MODE_COLOUR])} />
          {annotation.text}
        </li>
      ))}
    </ul>
  );
}
