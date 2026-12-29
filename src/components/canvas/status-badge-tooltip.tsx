"use client";

import { type ReactNode, type RefObject } from "react";

import { findErrorSources } from "kzkt/simulation/figure-sources";

import { buildStatusBadgeGroups, STATUS_MEANING, type StatusBadge } from "@/board/node-badges";
import { findNodeCause, type NodeCause } from "@/board/node-cause";
import { buildNodeMarks, findStatusExplanation } from "@/board/status-explanations";
import {
  PanelCardBody,
  PanelCardFigure,
  PanelCardFooter,
  PanelCardHeader,
  PanelCardTitle,
} from "@/components/ui/panel";
import { buildRenderableNodes } from "@/render/graph-layer";
import { BADGE_LEVEL_COLOUR, type Tone } from "@/shared/lib/colours";
import { capitaliseLabel, formatUtilisation } from "@/shared/lib/format";

import { findFocusForSelection } from "./find-selection-actions";
import { FixAction, getFixLabel } from "./fix-action";
import { MarkTooltip } from "./hover-panel";
import { IgnoreIssueTrigger } from "./ignore-controls";
import { toNodeCauseWords } from "./inspector/cause-line";
import { describeErrorsOverlap, ErrorsRows } from "./inspector/reading-sources";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { useShowIssue } from "./issues-panel";
import { useIgnoredIssues, useIssues } from "./issues-provider";
import { components, rules } from "./registry";
import { useSolution, useSolveInput } from "./solution-provider";
import { StatusIcon } from "./status-icon";
import { SubjectLink } from "./subject-link";

import type { ErrorSources } from "kzkt/simulation/figure-sources";
import type { Issue, NodeState } from "kzkt/simulation/output";

interface BadgeContext {
  nodeId: string;
  state: NodeState;
  /** The issue that the status mark stands for too. */
  explanation: Issue | undefined;
  /** The issue with a badge of its own, where the panel is kept and so can be pressed. */
  pressable: Issue | undefined;
  cause: NodeCause | undefined;
  /** The issues at the cause, where this node fails only because of them. */
  causeIssues: readonly Issue[];
  errorSources: ErrorSources;
  shedAbove: number;
  /** A component that states neither a rate nor a pool has no utilisation to show. */
  hasCeiling: boolean;
}

interface BadgeSectionProps {
  badge: StatusBadge;
  tone: Tone;
  context: BadgeContext;
}

interface NodeIgnoreIssueTriggerProps {
  issue: Issue;
  nodeId: string;
}

interface CauseIssuesProps {
  issues: readonly Issue[];
}

interface BoardErrorsRowsProps {
  context: BadgeContext;
}

interface CauseSentenceProps {
  cause: NodeCause | undefined;
}

interface StatusBadgeTooltipProps {
  /**
   * The board's host, for turning a host-relative rect into a client one.
   *
   * The positioner portals to the body and works in client coordinates, while everything
   * the canvas measures is relative to its own host — so one of the two has to convert, and
   * doing it here keeps `localPoint` the single definition of the board's coordinates.
   *
   * The REF rather than the element, because reading `.current` during render is what
   * `react-hooks/refs` forbids and it is right to: the value is not needed to render, only
   * to measure. `getBoundingClientRect` below runs when the positioner measures.
   */
  hostRef: RefObject<HTMLElement | null>;
}

/**
 * What a badge under a card means, on hover. The badges carry no label, which is why they fit, and it is
 * why the fault figures could leave the card body. `CLAUDE.md` names the test that lets this be HTML over
 * the canvas.
 *
 * There is no DOM element to attach it to, because the badge is drawn in Pixi. `HoverPanel` takes a
 * virtual anchor for that.
 */
export function StatusBadgeTooltip({ hostRef }: StatusBadgeTooltipProps) {
  const resting = useInteraction((state) => state.hovered);
  const kept = useInteraction((state) => state.kept);
  const interaction = useInteractionStore();
  const hovered = kept?.mark ?? resting;
  const solution = useSolution();
  const { design, workload } = useSolveInput();
  const issues = useIssues();
  const ignored = useIgnoredIssues();

  if (hovered?.kind !== "badgeGroup") return null;

  const state = solution.nodes[hovered.nodeId];
  // The same list the discs were drawn from, issue and all — the row is packed,
  // so an index means nothing unless both sides agree about what leads it.
  const issue = buildNodeMarks(issues, solution).get(hovered.nodeId);
  const groups = buildStatusBadgeGroups(state, issue);
  // A kept panel is held by the badge it names, and a resting one by its slot in the row.
  const group = kept
    ? groups.find((each) => each.badges.some((badge) => badge.label === kept.badge))
    : groups[hovered.index];

  // The row is packed, so an index that resolved a moment ago can resolve to nothing
  // now — a node recovering between the hover and this render drops a whole group out
  // from under it. Nothing, rather than a stale reading.
  if (!group || !state) return null;

  const { screen } = hovered;
  const node = buildRenderableNodes(design, components, solution).find(
    (candidate) => candidate.id === hovered.nodeId,
  );
  const baseline = node?.component?.baseline;
  const shedAbove = baseline?.shedAbove ?? 1;
  const hasCeiling =
    node?.component?.archetype !== "client" &&
    (baseline?.replicaCapacityRps !== undefined || baseline?.concurrency !== undefined);
  const errorSources = findErrorSources(hovered.nodeId, { design, workload }, solution);
  const context: BadgeContext = {
    nodeId: hovered.nodeId,
    state,
    explanation: findStatusExplanation(issues, hovered.nodeId, state.status),
    pressable: kept ? issue : undefined,
    cause: findNodeCause({
      state,
      edges: design.edges,
      shedAbove,
      mainErrorSource: errorSources.main,
    }),
    // A switched-off cause too: the status word stays, and this says why.
    causeIssues: [...issues, ...ignored.issues].filter((each) =>
      each.alsoFailing?.includes(hovered.nodeId),
    ),
    errorSources,
    shedAbove,
    hasCeiling,
  };

  // ONE colour for the panel, from the group's level — the same value the run of
  // discs was filled with, so the border and the badges that raised it agree.
  const level = BADGE_LEVEL_COLOUR[group.level];
  const keptPanel = kept && {
    name: capitaliseLabel(group.badges[0]?.label ?? "Mark"),
    isFromKeyboard: kept.isFromKeyboard,
    onDismiss: () => {
      interaction.getState().setKept(undefined);
    },
  };

  return (
    <MarkTooltip
      hostRef={hostRef}
      screen={screen}
      tone={level}
      // Below, because the row is already below the card: above would cover the
      // very node the badge belongs to. Centred on the disc, which is what
      // anchoring to the badge's rect rather than the pointer's position buys.
      side="bottom"
      align="center"
      kept={keptPanel}
    >
      {/*
        Every badge in the run, stacked, because the group is what was hovered.
        Three reds are one claim about the node and reading them meant pointing
        at each disc in turn; this is the whole answer in one panel.
      */}
      {group.badges.map((badge) => (
        <BadgeSection key={badge.label} badge={badge} tone={level} context={context} />
      ))}
    </MarkTooltip>
  );
}

/**
 * One badge inside a group's panel: a title bar in the group's colour, and what it means.
 *
 * The ICON is per badge even though the colour is per group, matching the discs: the run
 * says how bad, and the shapes inside it say which things. `badge`'s own fields — label,
 * status, isFailing, severity — are exactly what `StatusIcon` resolves a shape from, the same
 * fields `getStatusBadgeIcon` reads on the Pixi side; passed straight through rather than
 * re-derived, so the panel cannot show a different shape from the disc that raised it.
 */
function BadgeSection({ badge, tone, context }: BadgeSectionProps) {
  const icon = (
    <StatusIcon
      label={badge.label}
      status={badge.status}
      isFailing={badge.isFailing}
      severity={badge.severity}
      aria-hidden
    />
  );
  const title = capitaliseLabel(badge.label);
  const figure = findBadgeFigure(badge, context);
  const body = describeBadge(badge, context);
  const footer = badge.label === "errors" ? describeErrorsOverlap(context) : undefined;
  const isIssueBadge = badge.severity !== undefined;
  const { pressable } = context;
  const rule = pressable && rules.find((each) => each.id === pressable.ruleId);
  const isFixOffered = pressable !== undefined && getFixLabel(rule, pressable) !== undefined;
  const hasFix = isIssueBadge && isFixOffered;

  return (
    <div className="flex flex-col">
      <PanelCardHeader tone={tone} icon={icon}>
        <PanelCardTitle>{title}</PanelCardTitle>
        {figure !== undefined && <PanelCardFigure>{figure}</PanelCardFigure>}
        {pressable && isIssueBadge && (
          <span className="-my-1 ml-auto flex">
            <NodeIgnoreIssueTrigger issue={pressable} nodeId={context.nodeId} />
          </span>
        )}
      </PanelCardHeader>
      <PanelCardBody>
        {body}
        {pressable && hasFix && (
          <div className="flex justify-end">
            <FixAction issue={pressable} rule={rule} findFocusAfterApply={findFocusForSelection} />
          </div>
        )}
      </PanelCardBody>
      {footer && <PanelCardFooter>{footer}</PanelCardFooter>}
    </div>
  );
}

/**
 * The figure in a badge's title bar. A status has the figure at the top of the inspector, its
 * utilisation, and what a full pool refuses stands in Errors.
 */
const findBadgeFigure = (badge: StatusBadge, context: BadgeContext): string | undefined => {
  const isStatusBadge = badge.status !== undefined && badge.severity === undefined;
  if (!isStatusBadge) return badge.value;

  const { state, shedAbove, hasCeiling } = context;
  if (state.status === "down") return state.offeredRps > 0 ? "100%" : undefined;
  if (!hasCeiling) return undefined;
  return formatUtilisation(state.utilisation, shedAbove < 1 ? shedAbove : undefined);
};

/** What stands under a badge's title: the reading that explains it, then where it comes from. */
const describeBadge = (badge: StatusBadge, context: BadgeContext): ReactNode => {
  const { state, cause, explanation } = context;
  const meaning = <p className="text-muted-foreground">{badge.description}</p>;
  if (badge.severity !== undefined) return meaning;
  if (badge.label === "errors") return <BoardErrorsRows context={context} />;

  if (cause?.kind === "waits-on") {
    const poolMeaning = explanation?.message ?? STATUS_MEANING[state.status];
    return (
      <>
        <p className="text-muted-foreground">{poolMeaning}</p>
        <CauseSentence cause={cause} />
      </>
    );
  }
  // A failing node's own limits are not the story: where its errors come from is.
  if (cause?.kind === "errors") {
    return (
      <>
        <CauseSentence cause={cause} />
        <CauseIssues issues={context.causeIssues} />
      </>
    );
  }

  return (
    <>
      {meaning}
      <CauseSentence cause={cause} />
      <CauseIssues issues={context.causeIssues} />
    </>
  );
};

/** The ignore trigger of a kept panel of a node's badge, which closes the panel once the rule is off. */
function NodeIgnoreIssueTrigger({ issue, nodeId }: NodeIgnoreIssueTriggerProps) {
  const interaction = useInteractionStore();

  return (
    <IgnoreIssueTrigger
      issue={issue}
      place={{ kind: "node", id: nodeId }}
      findFocusAfter={findFocusForSelection}
      onIgnored={() => {
        interaction.getState().setKept(undefined);
      }}
    />
  );
}

/** Each issue at the cause, as a press that selects where it is. */
function CauseIssues({ issues }: CauseIssuesProps) {
  const interaction = useInteractionStore();
  const show = useShowIssue();
  const { issues: ignoredIssues } = useIgnoredIssues();

  return issues.map((issue) => {
    const handlePress = () => {
      show(issue);
      interaction.getState().setKept(undefined);
    };
    return (
      <p key={issue.ruleId}>
        Issue:{" "}
        <button
          type="button"
          className="focus-ring rounded-sm text-left font-medium text-foreground underline underline-offset-4"
          onClick={handlePress}
        >
          {issue.title}
        </button>
        {ignoredIssues.includes(issue) && " (ignored)"}
      </p>
    );
  });
}

/** The rows of the inspector's Errors panel. A node named in one leads away, so the kept panel closes. */
function BoardErrorsRows({ context }: BoardErrorsRowsProps) {
  const interaction = useInteractionStore();
  const handleSelect = () => {
    interaction.getState().setKept(undefined);
  };
  return (
    <div className="flex flex-col">
      <ErrorsRows input={context} onSelect={handleSelect} />
    </div>
  );
}

/** "Waits on Payments", with the node in the sentence as a link. */
function CauseSentence({ cause }: CauseSentenceProps) {
  const interaction = useInteractionStore();
  if (cause === undefined) return null;
  if (cause.kind === "hot-shard") return <p>One hot shard is full.</p>;

  const { words, nodeId } = toNodeCauseWords(cause);
  const sentence = capitaliseLabel(words);
  const subject = nodeId === undefined ? undefined : ({ kind: "node", nodeId } as const);
  // The link leads away from the mark, so the kept panel closes.
  const handleSelect = () => {
    interaction.getState().setKept(undefined);
  };

  return (
    <p>
      {sentence} {subject && <SubjectLink subject={subject} onSelect={handleSelect} />}
    </p>
  );
}
