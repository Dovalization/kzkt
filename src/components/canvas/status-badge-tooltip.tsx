"use client";

import { type ReactNode, type RefObject } from "react";

import { findErrorSources } from "kzkt/simulation/figure-sources";

import { buildStatusBadgeGroups, STATUS_MEANING, type StatusBadge } from "@/board/node-badges";
import { findNodeCause, type NodeCause } from "@/board/node-cause";
import { getMeterReading } from "@/board/node-figures";
import { buildNodeMarks, findStatusExplanation } from "@/board/status-explanations";
import { LoadBar } from "@/components/ui/load-bar";
import {
  PanelCardBody,
  PanelCardFigure,
  PanelCardHeader,
  PanelCardRow,
  PanelCardRows,
  PanelCardTitle,
} from "@/components/ui/panel";
import { buildRenderableNodes } from "@/render/graph-layer";
import { BADGE_LEVEL_COLOUR, type Tone } from "@/shared/lib/colours";
import { capitaliseLabel, formatUtilisation } from "@/shared/lib/format";

import { findFocusForSelection } from "./find-selection-actions";
import { useFindings } from "./findings-provider";
import { FixAction } from "./fix-action";
import { MarkTooltip } from "./hover-panel";
import { toNodeCauseWords } from "./inspector/cause-line";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { components, rules } from "./registry";
import { useSolution, useSolveInput } from "./solution-provider";
import { StatusIcon } from "./status-icon";
import { SubjectLink } from "./subject-link";

import type { Finding, NodeState } from "kzkt/simulation/output";

interface BadgeContext {
  state: NodeState;
  /** The finding that the status mark stands for too. */
  explanation: Finding | undefined;
  /** The finding with a badge of its own, where the panel is kept and so can be pressed. */
  pressable: Finding | undefined;
  cause: NodeCause | undefined;
  nominalRps: number;
  shedAbove: number;
}

interface BadgeSectionProps {
  badge: StatusBadge;
  tone: Tone;
  context: BadgeContext;
}

interface PoolReadingProps {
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
  const findings = useFindings();

  if (hovered?.kind !== "badgeGroup") return null;

  const state = solution.nodes[hovered.nodeId];
  // The same list the discs were drawn from, finding and all — the row is packed,
  // so an index means nothing unless both sides agree about what leads it.
  const finding = buildNodeMarks(findings, solution).get(hovered.nodeId);
  const groups = buildStatusBadgeGroups(state, finding);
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
  const shedAbove = node?.component?.baseline.shedAbove ?? 1;
  const mainErrorSource = findErrorSources(hovered.nodeId, { design, workload }, solution).main;
  const context: BadgeContext = {
    state,
    explanation: findStatusExplanation(findings, hovered.nodeId, state.status),
    pressable: kept ? finding : undefined,
    cause: findNodeCause({ state, edges: design.edges, shedAbove, mainErrorSource }),
    nominalRps: node?.nominalRps ?? 0,
    shedAbove,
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
  const body = describeBadge(badge, context);
  const isFindingBadge = badge.severity !== undefined;
  const { pressable } = context;
  const rule = pressable && rules.find((each) => each.id === pressable.ruleId);
  const hasFix = isFindingBadge && rule?.fix !== undefined;

  return (
    <div className="flex flex-col">
      <PanelCardHeader tone={tone} icon={icon}>
        <PanelCardTitle>{title}</PanelCardTitle>
        {badge.value !== undefined && <PanelCardFigure>{badge.value}</PanelCardFigure>}
      </PanelCardHeader>
      <PanelCardBody>
        {body}
        {pressable && hasFix && (
          <div className="flex justify-end">
            <FixAction
              finding={pressable}
              rule={rule}
              findFocusAfterApply={findFocusForSelection}
            />
          </div>
        )}
      </PanelCardBody>
    </div>
  );
}

/** What stands under a badge's title: the reading that explains it, then where it comes from. */
const describeBadge = (badge: StatusBadge, context: BadgeContext): ReactNode => {
  const { cause } = context;
  const meaning = <p className="text-muted-foreground">{badge.description}</p>;
  if (badge.severity !== undefined) return meaning;

  const isPoolWait = cause?.kind === "waits-on";
  if (badge.label === "errors") {
    return (
      <>
        {isPoolWait ? <p className="text-muted-foreground">Refused here, pool full</p> : meaning}
        <CauseSentence cause={cause} />
      </>
    );
  }

  if (isPoolWait) return <PoolReading context={context} />;
  // A failing node's own limits are not the story: where its errors come from is.
  if (cause?.kind === "errors") return <CauseSentence cause={cause} />;

  return (
    <>
      {meaning}
      <CauseSentence cause={cause} />
    </>
  );
};

/** A full thread pool: the meter that stays low, why, and the node that the threads wait on. */
function PoolReading({ context }: PoolReadingProps) {
  const { state, cause, explanation, nominalRps, shedAbove } = context;
  const meaning = explanation?.message ?? STATUS_MEANING[state.status];
  const reading = getMeterReading(state, nominalRps);
  const utilisation = formatUtilisation(state.utilisation, shedAbove);

  return (
    <>
      <LoadBar
        reading={reading}
        utilisation={state.utilisation}
        status={state.status}
        shedAbove={shedAbove}
        className="-mx-3"
      />
      <PanelCardRows>
        <PanelCardRow label="Utilisation">{utilisation}</PanelCardRow>
      </PanelCardRows>
      <p className="text-muted-foreground">{meaning}</p>
      <CauseSentence cause={cause} />
    </>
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
