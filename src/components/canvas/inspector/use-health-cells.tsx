"use client";

import { useState } from "react";

import { getNodeDisplayName } from "kzkt/design/display-name";
import {
  type BreakingPoint,
  type HeadroomRange,
  TRAFFIC_LADDER,
} from "kzkt/simulation/traffic-sweep";

import { FAILING_MEANING, STATUS_MEANING } from "@/board/node-badges";
import { findStatusExplanation } from "@/board/status-explanations";
import { SpokenFigure } from "@/components/ui/spoken-figure";
import { useDelayedFlag } from "@/components/ui/use-delayed-flag";
import { STATUS_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import {
  formatErrorRate,
  formatFactor,
  formatLatency,
  formatRps,
  formatUtilisation,
  isVisibleChange,
} from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { useFindings } from "../findings-provider";
import { useHeadroom } from "../headroom-provider";
import {
  BASE_FACTOR,
  failsAtBaseTraffic,
  formatAtMostBase,
  formatPastCeiling,
} from "../headroom-range-words";
import { components } from "../registry";
import { useSolveInput } from "../solution-provider";
import { SubjectLink } from "../subject-link";
import { findTakenWithIt } from "./blast-radius";
import { CauseLine, formatCause, NodeCauseSentence, toNodeCauseWords } from "./cause-line";
import { WorkingSweep } from "./health-card";
import {
  describeImpactOutcome,
  DOWN_HEADROOM_LINE,
  DOWN_LINE,
  formatHeadroomCause,
  formatHeadroomFooter,
  formatPastCeilingFooter,
  formatTakenCaption,
  formatTakenHeading,
  formatTakenName,
  type ImpactOutcome,
} from "./health-card-words";
import { PanelFooter, PanelGroupHeading, PanelLine, PanelRow } from "./health-panel";
import { FAILING_LABEL, STATUS_LABEL } from "./status";

import type { HealthCellWords } from "./health-card";
import type { BlastRadiusWork } from "./use-blast-radius";
import type { NodeCause } from "@/board/node-cause";
import type { Design } from "kzkt/design/design";
import type { NodeStatus } from "kzkt/primitives";
import type { SolveComparison } from "kzkt/simulation/solve-diff";
import type { ReactNode } from "react";

export interface HealthCellsInput {
  nodeId: string;
  status: NodeStatus;
  statusLabel: string;
  /** "22% utilisation". */
  statusValue: string;
  /** "22%". */
  compactStatusValue: string;
  /** Where the node's states start, which the Now panel draws and lists. */
  limits: StatusLimits;
  /** Offered traffic and none of it answered, so its utilisation has no basis. */
  hasNoAnswers: boolean;
  /** "52%", when requests fail behind a quiet status. */
  failedShare: string | undefined;
  /** Why the node has this status, when the figure beside it does not say so. */
  cause: NodeCause | undefined;
  blastRadius: BlastRadiusWork;
}

interface StatusDetailInput {
  status: NodeStatus;
  limits: StatusLimits;
  /** The share of requests that fail, coloured, when they fail behind a quiet status. */
  failure: ReactNode;
  cause: NodeCause | undefined;
  /** The message of the rule that explains the status, which the board's panel says too. */
  explanation: string | undefined;
}

export interface StatusLimits {
  utilisation: number;
  /** Where it starts to shed, as a share. Absent when it sheds nothing before it saturates. */
  shedAbove: number | undefined;
  /** Where a stated rate limit starts to refuse, as a sentence. */
  rateLimitNote: string | undefined;
}

export interface HealthCells {
  cells: HealthCellWords[];
}

/** A settled headroom cell, held while a run is on its way so its words do not blink. */
interface SettledHeadroomCell {
  cell: HealthCellWords;
  /** What the panel says, so that a change to it alone is not held back. */
  detailKey: string;
  /** The node gave way at today's traffic, which a quiet status now contradicts. */
  failsToday: boolean;
}

const NO_SOLVES_YET: HeadroomRange = { lowerFactor: 0, upperFactor: undefined };

/** The traffic of today, the first rung of the ladder. */

const CEILING_FACTOR = TRAFFIC_LADDER[TRAFFIC_LADDER.length - 1] ?? 1;
const CEILING = formatFactor(CEILING_FACTOR);
const NO_LIMIT_REACHED = "no limit reached";
const AT_ITS_LIMIT_NOW = "at its limit now";

/** "concurrency limit at 2.25×". A node that sheds refuses past its threshold. */
const formatLimitAnswer = (status: NodeStatus, figure: string): string => {
  const limit = status === "shedding" ? "refuses" : formatHeadroomCause(status);
  return limit === undefined ? figure : `${limit} at ${figure}`;
};

/** The name and hover text of a Headroom cell at work. */
const TRYING_WORDS = `Trying traffic up to ${CEILING}`;

/** A count of the nodes a stop takes shows after this long, so a quick answer never flickers. */
const WORKING_DELAY_MS = 150;

/** The If this dies panel names this many nodes, and counts the rest. */
const IMPACT_ROWS_SHOWN = 5;

/** The words of a Now figure that has no basis, for a screen reader. */
const NO_UTILISATION_WORDS = "no utilisation to show";
/** The words of a Headroom figure for a node that is down, for a screen reader. */
const NO_HEADROOM_WORDS = "nothing to measure";

const QUIET_STATUSES: readonly NodeStatus[] = ["idle", "healthy"];

const POOL_WAITS_MEANING =
  "Every thread waits on a call, so it refuses requests while it still has capacity.";
const POOL_BUSY_MEANING =
  "Every thread is busy or waiting on a call, so it refuses the requests that do not fit.";

const renderMuted = (text: string): ReactNode => (
  <span className="text-muted-foreground-subtle">{text}</span>
);

/** The tone of words about a status, which a quiet status does not take. */
const getStatusTone = (status: NodeStatus): string | undefined =>
  QUIET_STATUSES.includes(status) ? undefined : TEXT_TONE[STATUS_COLOUR[status]];

/** What the status means for this node, in one sentence, in the panel of the status. */
const getStatusMeaning = (status: NodeStatus, cause: NodeCause | undefined): string => {
  if (status === "queueing" && cause?.kind === "waits-on") return POOL_WAITS_MEANING;
  return status === "queueing" ? POOL_BUSY_MEANING : STATUS_MEANING[status];
};

/**
 * The panel of the status: the utilisation, what the status means, and the cause with its node
 * inline. The bar above it shows where the node sheds, so no row repeats the thresholds.
 */
const buildStatusDetail = ({
  status,
  limits,
  failure,
  cause,
  explanation,
}: StatusDetailInput): ReactNode => {
  const causeSentence = cause && <NodeCauseSentence cause={cause} />;
  if (status === "down") {
    return (
      <>
        <PanelLine>{DOWN_LINE}</PanelLine>
        {causeSentence}
      </>
    );
  }

  const { utilisation, shedAbove, rateLimitNote } = limits;
  const utilisationText = formatUtilisation(utilisation, shedAbove);
  const meaning = failure ? FAILING_MEANING : (explanation ?? getStatusMeaning(status, cause));
  const utilisationTone = getStatusTone(status);
  return (
    <>
      <PanelRow
        label="Utilisation"
        value={<span className={utilisationTone}>{utilisationText}</span>}
      />
      {failure && <PanelRow label="Errors" value={failure} />}
      <PanelLine>{meaning}</PanelLine>
      {causeSentence}
      {rateLimitNote && <PanelLine>{rateLimitNote}</PanelLine>}
    </>
  );
};

const buildNowCell = (input: HealthCellsInput): HealthCellWords => {
  const tone = STATUS_COLOUR[input.status];
  const figureTone = getStatusTone(input.status);
  const figure = input.hasNoAnswers ? (
    renderMuted("—")
  ) : (
    <span className={figureTone}>{input.statusValue.split(" ")[0]}</span>
  );
  const compactFigure = input.hasNoAnswers ? (
    renderMuted("—")
  ) : (
    <span className={figureTone}>{input.compactStatusValue}</span>
  );
  const value = input.hasNoAnswers ? NO_UTILISATION_WORDS : input.statusValue;

  return {
    kind: "now",
    label: input.statusLabel,
    status: input.status,
    tone,
    figure,
    compactFigure,
    caption: input.hasNoAnswers ? "utilisation" : input.statusValue.split(" ").slice(1).join(" "),
    name: `${input.statusLabel}, ${value}`,
    heading: <span className={figureTone}>{input.statusLabel}</span>,
  };
};

/** The status with its cause under it, and "Failing" in place of a quiet one when requests fail. */
const withCause = (
  now: HealthCellWords,
  { failedShare, cause, status, limits }: HealthCellsInput,
  design: Design,
  explanation: string | undefined,
): HealthCellWords => {
  const failure = failedShare && (
    <span className={TEXT_TONE[STATUS_COLOUR.saturated]}>{failedShare}</span>
  );
  const causeWords = cause && toNodeCauseWords(cause);
  const name = failedShare ? `${FAILING_LABEL}, ${failedShare} errors` : now.name;

  return {
    ...now,
    ...(failure && {
      label: FAILING_LABEL,
      isFailing: true,
      tone: STATUS_COLOUR.saturated,
      figure: failure,
      compactFigure: failure,
      caption: "errors",
      heading: <span className={TEXT_TONE[STATUS_COLOUR.saturated]}>{FAILING_LABEL}</span>,
    }),
    name: causeWords ? `${name}, ${formatCause(causeWords, design)}` : name,
    cause: causeWords && <CauseLine {...causeWords} />,
    detail: buildStatusDetail({ status, limits, failure, cause, explanation }),
  };
};

interface HeadroomPanelWords {
  holdsAt: number;
  cause: string | undefined;
  trafficRps: number | undefined;
  footer: string | undefined;
}

const buildHeadroomDetail = ({ holdsAt, cause, trafficRps, footer }: HeadroomPanelWords) => {
  const holdsAtText = formatFactor(holdsAt);
  const trafficText = trafficRps === undefined ? undefined : `${formatRps(trafficRps)} rps`;
  return {
    detail: (
      <>
        {holdsAt > 0 && <PanelRow label="Holds at" value={holdsAtText} />}
        {cause && <PanelRow label="What happens" value={cause} isWords />}
        {trafficText && <PanelRow label="Traffic" value={trafficText} />}
        {footer && <PanelFooter>{footer}</PanelFooter>}
      </>
    ),
    detailKey: [holdsAt, cause, trafficRps, footer].join("|"),
  };
};

/**
 * A node that gives way at today's traffic. Its figure is the one figure in the row that takes a
 * colour, the tone of the status that the node is in now, because the failure is already here.
 */
const buildNoHeadroomCell = (
  status: NodeStatus,
  point: BreakingPoint,
  range: HeadroomRange,
): SettledHeadroomCell => {
  const caption = formatHeadroomCause(point.status);
  const { figure, spokenFigure } = formatAtMostBase(BASE_FACTOR);
  const tone = STATUS_COLOUR[status];
  const figureTone = getStatusTone(status);
  const isDown = status === "down";
  const shownFigure = isDown ? renderMuted("—") : <span className={figureTone}>{figure}</span>;
  const name = isDown ? `Headroom, ${NO_HEADROOM_WORDS}` : `Headroom ${spokenFigure}`;
  const { detail, detailKey } = isDown
    ? { detail: <PanelLine>{DOWN_HEADROOM_LINE}</PanelLine>, detailKey: DOWN_HEADROOM_LINE }
    : buildHeadroomDetail({
        holdsAt: range.lowerFactor,
        cause: caption,
        trafficRps: undefined,
        footer: formatHeadroomFooter(point),
      });
  return {
    cell: {
      kind: "headroom",
      label: "Headroom",
      tone,
      figure: shownFigure,
      compactFigure: shownFigure,
      caption,
      name: caption ? `${name}, ${caption}` : name,
      heading: <span className={figureTone}>No headroom</span>,
      detail,
      answer: AT_ITS_LIMIT_NOW,
    },
    detailKey,
    failsToday: true,
  };
};

/** Whether a cell is at work, and whether the wait has lasted long enough to show the sweep. */
interface CellWait {
  isWaiting: boolean;
  isShown: boolean;
}

function useHeadroomCell(nodeId: string, status: NodeStatus, wait: CellWait): HealthCellWords {
  const headroom = useHeadroom();
  const point = headroom.points?.find((candidate) => candidate.nodeId === nodeId);
  const range = headroom.nodeRanges.get(nodeId) ?? NO_SOLVES_YET;

  // The ladder ignores the slider, so a node can already be past the limit that its factor names.
  const isPastItsLimitNow = !QUIET_STATUSES.includes(status);

  const buildSettled = (): SettledHeadroomCell => {
    const base = { kind: "headroom" as const, label: "Headroom" };

    if (!point) {
      const { figure, spokenFigure } = formatPastCeiling(CEILING_FACTOR);
      const { detail, detailKey } = buildHeadroomDetail({
        holdsAt: 0,
        cause: undefined,
        trafficRps: headroom.ceilingRung?.nodes[nodeId]?.offeredRps,
        footer: formatPastCeilingFooter(CEILING_FACTOR),
      });
      return {
        cell: {
          ...base,
          tone: STATUS_COLOUR.healthy,
          figure,
          compactFigure: figure,
          caption: NO_LIMIT_REACHED,
          name: `Headroom ${spokenFigure}, ${NO_LIMIT_REACHED}`,
          answer: isPastItsLimitNow ? AT_ITS_LIMIT_NOW : `no limit up to ${CEILING}`,
          spokenAnswer: isPastItsLimitNow
            ? `${AT_ITS_LIMIT_NOW}, no limit up to ${CEILING}`
            : undefined,
          heading: (
            <>
              Headroom{" "}
              <SpokenFigure figure={figure} spokenFigure={spokenFigure} className="font-semibold" />
            </>
          ),
          detail,
        },
        detailKey,
        failsToday: false,
      };
    }

    if (failsAtBaseTraffic(range)) return buildNoHeadroomCell(status, point, range);

    const figure = formatFactor(point.atTrafficFactor);
    const caption = formatHeadroomCause(point.status);
    const { detail, detailKey } = buildHeadroomDetail({
      holdsAt: range.lowerFactor,
      cause: caption,
      trafficRps: point.offeredRps,
      footer: formatHeadroomFooter(point),
    });

    return {
      cell: {
        ...base,
        tone: STATUS_COLOUR[point.status],
        figure,
        compactFigure: figure,
        caption,
        name: caption ? `Headroom ${figure}, ${caption}` : `Headroom ${figure}`,
        answer: isPastItsLimitNow ? AT_ITS_LIMIT_NOW : formatLimitAnswer(point.status, figure),
        spokenAnswer: isPastItsLimitNow
          ? `${AT_ITS_LIMIT_NOW}, ${formatLimitAnswer(point.status, figure)}`
          : undefined,
        heading: (
          <>
            Headroom{" "}
            <SpokenFigure figure={figure} spokenFigure={figure} className="font-semibold" />
          </>
        ),
        detail,
      },
      detailKey,
      failsToday: false,
    };
  };

  const [held, setHeld] = useState<SettledHeadroomCell | undefined>(undefined);
  const settledNow = headroom.isRunning ? undefined : buildSettled();
  const isHeldStale =
    !wait.isWaiting &&
    settledNow !== undefined &&
    (held?.cell.name !== settledNow.cell.name || held.detailKey !== settledNow.detailKey);
  if (isHeldStale) setHeld(settledNow);

  // A held "No headroom" beside a quiet status says two things at once, so the wait shows at once.
  const isHeldContradicted =
    wait.isWaiting && held?.failsToday === true && QUIET_STATUSES.includes(status);

  if (wait.isShown || isHeldContradicted) {
    return {
      kind: "headroom",
      label: "Headroom",
      tone: STATUS_COLOUR.idle,
      figure: <WorkingSweep size="full" />,
      isFigureWide: true,
      compactFigure: <WorkingSweep size="compact" />,
      caption: undefined,
      name: `Headroom: ${TRYING_WORDS}`,
      heading: "Headroom",
      announcement: "Updating headroom",
      answer: <WorkingSweep size="full" />,
      spokenAnswer: TRYING_WORDS,
    };
  }

  const shown = wait.isWaiting ? held : (settledNow ?? held);
  if (!shown) {
    return {
      kind: "headroom",
      label: "Headroom",
      tone: STATUS_COLOUR.idle,
      figure: undefined,
      compactFigure: undefined,
      caption: undefined,
      name: "Headroom",
      heading: "Headroom",
    };
  }

  return { ...shown.cell, announcement: shown.cell.name };
}

/**
 * Where a node ends: its status, unless it ends healthy with nothing more to say, and its error
 * rate only when that rose. The full change is in the words a screen reader hears.
 */
function OutcomeValue({ outcome }: { outcome: ImpactOutcome }) {
  const showsStatus =
    outcome.status !== "healthy" || outcome.fromStatus !== undefined || !outcome.errors;
  const statusTone = getStatusTone(outcome.status);
  return (
    <>
      <span aria-hidden>
        {showsStatus && <span className={statusTone}>{STATUS_LABEL[outcome.status]}</span>}
        {showsStatus && outcome.fromStatus && (
          <span className="text-muted-foreground"> from {STATUS_LABEL[outcome.fromStatus]}</span>
        )}
        {showsStatus && outcome.errors && <span className="text-muted-foreground-subtle"> · </span>}
        {outcome.errors && (
          <span className={TEXT_TONE[STATUS_COLOUR.saturated]}>{outcome.errors}</span>
        )}
      </span>
      <span className="sr-only">{outcome.name}</span>
    </>
  );
}

/**
 * Where the whole design ends if this node dies, a row only for what changed. The p99 is of the
 * requests that are answered, which is not all of them once the node is down.
 */
function WholeDesignChanges({ comparison }: { comparison: SolveComparison }) {
  const hasErrorsChanged = isVisibleChange(comparison.errorRate * 100, 1);
  const hasP99Changed = isVisibleChange(comparison.p99Ms);
  if (!hasErrorsChanged && !hasP99Changed) return null;

  const errorsTone = comparison.errorRate > 0 ? TEXT_TONE[STATUS_COLOUR.saturated] : undefined;
  const errorsText = formatErrorRate(comparison.after.errorRate);
  const p99Text = formatLatency(comparison.after.p99Ms);
  return (
    <>
      <PanelGroupHeading>Whole design</PanelGroupHeading>
      {hasErrorsChanged && (
        <PanelRow label="Errors" value={<span className={errorsTone}>{errorsText}</span>} />
      )}
      {hasP99Changed && <PanelRow label="p99 of answered requests" value={p99Text} />}
    </>
  );
}

function useBlastRadiusCell(
  nodeId: string,
  work: BlastRadiusWork,
  wait: CellWait,
): HealthCellWords {
  const { design } = useSolveInput();
  const [heldComparison, setHeldComparison] = useState<SolveComparison | undefined>(undefined);
  const isNewAnswerShown =
    !wait.isWaiting && work.kind === "answered" && work.comparison !== heldComparison;
  if (isNewAnswerShown) setHeldComparison(work.comparison);
  const base = { kind: "dies" as const, label: "If this dies" };

  if (work.kind === "none") {
    return {
      ...base,
      tone: STATUS_COLOUR.idle,
      figure: renderMuted("—"),
      compactFigure: renderMuted("—"),
      caption: undefined,
      name: "If this dies: not checked, it has no capacity of its own",
      heading: "If this dies",
      detail: <PanelLine>Not checked: it has no capacity of its own.</PanelLine>,
    };
  }

  // Before the sweep shows, the last answer stays, so a quick solve does not blank the cell.
  const comparison = wait.isShown
    ? undefined
    : wait.isWaiting || work.kind !== "answered"
      ? heldComparison
      : work.comparison;

  if (!comparison) {
    return {
      ...base,
      tone: STATUS_COLOUR.idle,
      figure: wait.isShown && <WorkingSweep size="full" />,
      isFigureWide: true,
      compactFigure: wait.isShown && <WorkingSweep size="compact" />,
      caption: undefined,
      name: "If this dies: checking what breaks",
      heading: "If this dies",
      announcement: wait.isShown ? "Checking what breaks" : undefined,
      answer: wait.isShown && <WorkingSweep size="full" />,
      spokenAnswer: "checking what breaks",
    };
  }

  const taken = findTakenWithIt(comparison, nodeId);
  if (taken.length === 0) {
    const name = "If this dies, nothing else goes down";
    return {
      ...base,
      tone: STATUS_COLOUR.idle,
      figure: (
        <span className="truncate text-xs text-muted-foreground-subtle">
          Nothing else goes down
        </span>
      ),
      isFigureWide: true,
      compactFigure: renderMuted("—"),
      caption: undefined,
      name,
      heading: "Nothing else goes down",
      detail: <WholeDesignChanges comparison={comparison} />,
      announcement: name,
      answer: "nothing else goes down",
    };
  }

  const count = String(taken.length);
  const caption = formatTakenCaption(taken.length);
  const tone = STATUS_COLOUR.saturated;
  const name = formatTakenName(taken.length);
  const goesDown = taken.length === 1 ? "node goes down" : "nodes go down";
  const { counted, verb } = formatTakenHeading(taken.length);
  const shownOutcomes = taken.slice(0, IMPACT_ROWS_SHOWN).map((impact) => ({
    nodeId: impact.nodeId,
    outcome: describeImpactOutcome(getNodeDisplayName(impact.nodeId, design, components), impact),
  }));
  const hiddenCount = taken.length - shownOutcomes.length;

  return {
    ...base,
    tone,
    figure: <span className={TEXT_TONE[tone]}>{count}</span>,
    compactFigure: <span className={TEXT_TONE[tone]}>{count}</span>,
    caption,
    name,
    announcement: name,
    answer: (
      <>
        <span className={cn("font-mono", TEXT_TONE[tone])}>{count}</span> {goesDown}
      </>
    ),
    spokenAnswer: `${count} ${goesDown}`,
    heading: (
      <>
        If this dies,{" "}
        <span className={TEXT_TONE[tone]}>
          <span className="font-mono">{count}</span> {counted}
        </span>{" "}
        {verb}
      </>
    ),
    detail: (
      <>
        {shownOutcomes.map(({ nodeId, outcome }) => (
          <PanelRow
            key={nodeId}
            label={<SubjectLink subject={{ kind: "node", nodeId }} />}
            value={<OutcomeValue outcome={outcome} />}
          />
        ))}
        {hiddenCount > 0 && (
          <p className="text-xs leading-[22px] text-muted-foreground-subtle">
            and {String(hiddenCount)} more
          </p>
        )}
        <WholeDesignChanges comparison={comparison} />
      </>
    ),
  };
}

/**
 * When each cell is at work (ADR-053). An edit, and the first load, start the ladder and the blast
 * radius of one design together, and both cells wait until the ladder settles and the blast radius
 * answers, so the two answers appear together. A selection or the traffic slider runs the blast
 * radius alone, and the Headroom cell keeps its figure.
 */
function useCellWaits(work: BlastRadiusWork): { headroomWait: CellWait; diesWait: CellWait } {
  const headroom = useHeadroom();
  const [pair, setPair] = useState<{ ladderKey: string; isReleased: boolean } | undefined>(
    undefined,
  );

  const ladderKey = work.kind === "none" ? undefined : work.ladderKey;
  const isPairStarted =
    ladderKey !== undefined &&
    headroom.isRunning &&
    ladderKey === headroom.inputKey &&
    pair?.ladderKey !== ladderKey;
  if (isPairStarted) setPair({ ladderKey, isReleased: false });

  const isBothAnswered = !headroom.isRunning && work.kind === "answered";
  const isPairOpen = isPairStarted || (pair?.ladderKey === ladderKey && pair?.isReleased === false);
  const isPairReleased = isPairOpen && isBothAnswered && ladderKey !== undefined;
  if (isPairReleased) setPair({ ladderKey, isReleased: true });

  const isPairWaiting = isPairOpen && !isBothAnswered;
  const isHeadroomWaiting = headroom.isRunning || isPairWaiting;
  const isDiesWaiting = work.kind === "working" || isPairWaiting;

  return {
    headroomWait: {
      isWaiting: isHeadroomWaiting,
      isShown: useDelayedFlag(isHeadroomWaiting, WORKING_DELAY_MS),
    },
    diesWait: {
      isWaiting: isDiesWaiting,
      isShown: useDelayedFlag(isDiesWaiting, WORKING_DELAY_MS),
    },
  };
}

/** The words of the three cells of a node's health card. */
export function useHealthCells(input: HealthCellsInput): HealthCells {
  const { design } = useSolveInput();
  const findings = useFindings();
  const { headroomWait, diesWait } = useCellWaits(input.blastRadius);
  const headroom = useHeadroomCell(input.nodeId, input.status, headroomWait);
  const dies = useBlastRadiusCell(input.nodeId, input.blastRadius, diesWait);

  const explanation = findStatusExplanation(findings, input.nodeId, input.status)?.message;
  const now = withCause(buildNowCell(input), input, design, explanation);

  return { cells: [now, headroom, dies] };
}
