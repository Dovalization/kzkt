"use client";

import { type ReactNode, type RefObject } from "react";

import { getEdgeDisplayName } from "kzkt/design/display-name";
import { getEdge } from "kzkt/design/lookup";
import { buildWorstIssueBySubject } from "kzkt/simulation/rules/issues-pipeline";
import { Hourglass, Quote, RotateCwFadingClock } from "lucide-react";

import { buildEdgeAnnotations, type EdgeBadgeKind } from "@/board/edge-badges";
import { PanelCardBody, PanelCardHeader, PanelCardTitle } from "@/components/ui/panel";
import { MODE_COLOUR, SEVERITY_COLOUR, TEXT_TONE, type Tone } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { EdgeCardBody } from "./edge-card";
import { findFocusForSelection } from "./find-selection-actions";
import { FixAction } from "./fix-action";
import { MarkTooltip } from "./hover-panel";
import { IgnoreIssueTrigger } from "./ignore-controls";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { useIssues } from "./issues-provider";
import { components, rules } from "./registry";
import { useSolution, useSolvedDesign, useSolveInput } from "./solution-provider";
import { StatusIcon } from "./status-icon";

import type { Edge } from "kzkt/design/design";
import type { Issue } from "kzkt/simulation/output";

interface EdgeOverlayPanelProps {
  /** The board's host, for turning a host-relative rect into a client one. */
  hostRef: RefObject<HTMLElement | null>;
}

/** What the board's panel for an edge says, and the tone of its ring. */
interface EdgePanelContent {
  tone: Tone;
  body: ReactNode;
  /** The issue of the mark, where the panel is about it and can offer its fix. */
  issue: Issue | undefined;
}

interface CallIgnoreIssueTriggerProps {
  issue: Issue;
  edgeId: string;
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
  const { issue } = content;
  const rule = issue && rules.find((each) => each.id === issue.ruleId);
  const fix = kept && issue && rule?.fix !== undefined && (
    <div className="flex justify-end px-3 pb-3">
      <FixAction issue={issue} rule={rule} findFocusAfterApply={findFocusForSelection} />
    </div>
  );

  const badge = hovered.kind === "edgeBadge" ? hovered.badge : undefined;
  const isModeMark = badge === "async" || badge === "awaited";
  const edgeName = getEdgeDisplayName(hovered.edgeId, design, components, workload.requestClasses);
  const keptPanel = kept && {
    name: issue?.title ?? edgeName,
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
  const issues = useIssues();

  if (edgeId === undefined) return undefined;

  // Gone between the hover and this render — a delete, most often.
  const edge = getEdge(design, edgeId);
  const state = solution.edges[edgeId];
  if (!edge || !state) return undefined;
  if (!hasEdgePanel(state.attemptedRps, badge)) return undefined;

  if (badge === "issue") {
    const issue = buildWorstIssueBySubject(issues, "edge").get(edgeId);
    return issue && buildIssueContent(issue, edgeId);
  }
  const isModeMark = badge === "async" || badge === "awaited";
  if (isModeMark && edge.mode === "async") {
    return { tone: "status-idle", body: <ModeNote mode={badge} />, issue: undefined };
  }

  const body = (
    <>
      <EdgeCardBody edge={edge} />
      {/* The icon of a label that did not fit beside its edge says that label in full. */}
      {badge === "label" && <Annotations edge={edge} />}
    </>
  );
  return { tone: "status-idle", body, issue: undefined };
};

const buildIssueContent = (issue: Issue, edgeId: string): EdgePanelContent => {
  const tone = SEVERITY_COLOUR[issue.severity];
  const icon = <StatusIcon severity={issue.severity} aria-hidden />;
  const body = (
    <>
      <PanelCardHeader tone={tone} icon={icon}>
        <PanelCardTitle>{issue.title}</PanelCardTitle>
        <CallIgnoreIssueTrigger issue={issue} edgeId={edgeId} />
      </PanelCardHeader>
      {/* `message`, not `meaning`: the texts that teach are in the Issues panel. */}
      <PanelCardBody className="pb-2">
        <p className="text-muted-foreground">{issue.message}</p>
      </PanelCardBody>
    </>
  );

  return { tone, body, issue };
};

/** The ignore trigger of a kept panel of a call's issue, which closes the panel once the rule is off. */
function CallIgnoreIssueTrigger({ issue, edgeId }: CallIgnoreIssueTriggerProps) {
  const interaction = useInteractionStore();
  const isKept = useInteraction((state) => state.kept !== undefined);
  if (!isKept) return null;

  return (
    <span className="-my-1 ml-auto flex">
      <IgnoreIssueTrigger
        issue={issue}
        place={{ kind: "edge", id: edgeId }}
        findFocusAfter={findFocusForSelection}
        onIgnored={() => {
          interaction.getState().setKept(undefined);
        }}
      />
    </span>
  );
}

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
