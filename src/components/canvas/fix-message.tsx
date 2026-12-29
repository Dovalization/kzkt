import { getEdge } from "kzkt/design/lookup";
import { formatErrorRate, formatErrorRateOf } from "kzkt/simulation/figure-format";
import { servesLess } from "kzkt/simulation/figure-moves";
import { formatStormShare } from "kzkt/simulation/storm-errors";
import { TriangleExclamationPoint, X } from "lucide-react";

import { toLinkedSubject } from "@/board/subject-links";
import { plural } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { SubjectLink } from "./subject-link";

import type { HigherLoadCheck } from "./use-higher-load-check";
import type { HigherLoadLoss, LoadLoss } from "@/simulation/higher-load-check";
import type { LargeSize } from "@/simulation/large-sizes";
import type { MovedLimit } from "@/simulation/moved-limits";
import type { Design } from "kzkt/design/design";
import type { MessageLoss } from "kzkt/design/fix-proof";
import type { LostMessageShares } from "kzkt/simulation/figure-moves";
import type { Issue, IssueSubject, SolveResult } from "kzkt/simulation/output";
import type { IssuesComparison } from "kzkt/simulation/rules/issues-pipeline";
import type { ReactNode } from "react";

/**
 * The one warning of a fix preview: what does not go as a person expects from a fix. What goes as
 * expected is not said. Where a fix has more than one of these, the worst is the message.
 */

const NAME_LIST = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

export interface FixEffects {
  design: Design;
  currentSystem: SolveResult["system"];
  resultingSystem: SolveResult["system"];
  issues: IssuesComparison;
  /** The issue that the fix is for, where the design still has it after the fix. */
  remainingIssue: Issue | undefined;
  /** The nodes that the fix gives another size. */
  sizedNodeIds: ReadonlySet<string>;
  /** The nodes that refuse requests after the fix, which is news. */
  movedLimits: readonly MovedLimit[];
  /** The nodes that the fix makes more than ten times as large. */
  largeSizes: readonly LargeSize[];
  /** Where the fix loses a larger share of the messages, though it delivers no fewer. */
  messageLoss: MessageLoss | undefined;
  /** The share of the messages that the async calls lose, now and with the fix. */
  lostMessages?: LostMessageShares;
  /** Where requests still fail with the fix, as often as now, so that no figure shows them. */
  unmovedFailure?: UnmovedFailure;
}

export interface UnmovedFailure {
  share: number;
  subject: IssueSubject;
}

type FixMessage =
  | { kind: "servesLess"; limit: MovedLimit | undefined }
  | { kind: "servesLessAtHigherLoad"; loss: HigherLoadLoss }
  | { kind: "movesLimit"; limit: MovedLimit }
  | { kind: "losesMessages"; loss: MessageLoss }
  | { kind: "keepsIssue"; issue: Issue }
  | { kind: "makesLarge"; size: LargeSize }
  | { kind: "failsElsewhere"; failure: UnmovedFailure }
  | { kind: "addsIssues" };

type MessageTone = "warning" | "destructive";

const MESSAGE_TONE: Record<FixMessage["kind"], MessageTone> = {
  servesLess: "destructive",
  servesLessAtHigherLoad: "destructive",
  movesLimit: "warning",
  losesMessages: "warning",
  keepsIssue: "warning",
  makesLarge: "warning",
  failsElsewhere: "warning",
  addsIssues: "warning",
};

const isIssueAt = (nodeId: string, issue: Issue | undefined, design: Design): boolean =>
  issue?.subjects.some(({ kind, id }) =>
    kind === "node" ? id === nodeId : getEdge(design, id)?.to.nodeId === nodeId,
  ) ?? false;

/** The full node to name: the one that the issue moved to, or else the one that refuses the most. */
const pickLimit = ({ movedLimits, remainingIssue, design }: FixEffects): MovedLimit | undefined => {
  const worstFirst = [...movedLimits].sort((left, right) => right.refusedShare - left.refusedShare);
  return (
    worstFirst.find((limit) => isIssueAt(limit.nodeId, remainingIssue, design)) ?? worstFirst[0]
  );
};

export const findFixMessage = (
  effects: FixEffects,
  loadCheck: HigherLoadCheck,
): FixMessage | undefined => {
  const limit = pickLimit(effects);
  const loss = loadCheck.kind === "checked" ? loadCheck.loss : undefined;
  const [largeSize] = effects.largeSizes;

  if (servesLess(effects.currentSystem, effects.resultingSystem)) {
    return { kind: "servesLess", limit };
  }
  if (loss) return { kind: "servesLessAtHigherLoad", loss };
  if (limit) return { kind: "movesLimit", limit };
  if (effects.messageLoss) return { kind: "losesMessages", loss: effects.messageLoss };
  if (effects.remainingIssue) return { kind: "keepsIssue", issue: effects.remainingIssue };
  if (largeSize) return { kind: "makesLarge", size: largeSize };
  if (effects.unmovedFailure) return { kind: "failsElsewhere", failure: effects.unmovedFailure };
  return effects.issues.appeared.length > 0 ? { kind: "addsIssues" } : undefined;
};

const NO_DOUBT_KINDS = new Set<FixMessage["kind"]>(["addsIssues", "failsElsewhere"]);

/**
 * How the button that applies the fix reads beside the message. A new issue alone is no doubt, and
 * nor are requests that fail as often with the fix as without it.
 */
export const readApplyTone = (message: FixMessage | undefined): MessageTone | "none" =>
  message === undefined || NO_DOUBT_KINDS.has(message.kind) ? "none" : MESSAGE_TONE[message.kind];

const describeLossBeforeStorm = (loss: LoadLoss): string => {
  const percentAtFrom = Math.round(loss.lossShareAtFrom * 100);
  const worstPercent = Math.round(loss.worstLossShare * 100);
  const amount =
    worstPercent > percentAtFrom
      ? `up to ${worstPercent.toString()}%`
      : `${worstPercent.toString()}%`;
  return `From ${loss.fromTrafficFactor.toString()}× the traffic, it serves ${amount} fewer requests.`;
};

const describeLossInStorm = (loss: LoadLoss): string => {
  const shareAtFrom = formatStormShare(loss.lossShareAtFrom);
  const worstShare = formatStormShare(loss.worstLossShare);
  const amount = worstShare === shareAtFrom ? worstShare : `up to ${worstShare}`;
  return `From ${loss.fromTrafficFactor.toString()}× the traffic, a retry storm can start with this fix. In the storm, it serves ${amount} fewer requests.`;
};

export const describeHigherLoadLoss = ({ beforeStorm, inStorm }: HigherLoadLoss): string =>
  [
    ...(beforeStorm ? [describeLossBeforeStorm(beforeStorm)] : []),
    ...(inStorm ? [describeLossInStorm(inStorm)] : []),
  ].join(" ");

/** The figure to look at before a person buys ten times the size. */
const LARGE_SIZE_CAUSE: Record<LargeSize["cause"], string> = {
  traffic: "the traffic",
  writes: "the share of writes",
};

interface FixMessageBoxProps {
  message: FixMessage;
  effects: FixEffects;
  /** Runs after a click on a node or an edge in the message has selected it. */
  onSelect: () => void;
}

interface NodeInTextProps {
  nodeId: string;
  onSelect: () => void;
}

interface RemainingPlacesProps {
  issue: Issue;
  effects: FixEffects;
  onSelect: () => void;
}

const BOX_TONE: Record<MessageTone, string> = {
  warning: "bg-warning/10 ring-warning/40 [&>svg]:text-warning",
  destructive: "bg-destructive/10 ring-destructive/40 [&>svg]:text-destructive",
};

export function FixMessageBox({ message, effects, onSelect }: FixMessageBoxProps) {
  const tone = MESSAGE_TONE[message.kind];
  const Icon = tone === "warning" ? TriangleExclamationPoint : X;
  const { title, body } = writeMessage(message, effects, onSelect);

  return (
    <div
      data-slot="fix-message"
      className={cn(
        "flex items-start gap-2.75 rounded-md px-3 py-2.5 ring-1 [&>svg]:mt-px [&>svg]:size-4.5 [&>svg]:shrink-0",
        BOX_TONE[tone],
      )}
    >
      <Icon aria-hidden />
      <div className="min-w-0 leading-5">
        <p className="font-semibold text-foreground">{title}</p>
        {body && <p className="text-muted-foreground">{body}</p>}
      </div>
    </div>
  );
}

/** A node named in the message, with the weight of the text around it. */
function NodeInText({ nodeId, onSelect }: NodeInTextProps) {
  const node = toLinkedSubject("node", nodeId);
  return <SubjectLink subject={node} onSelect={onSelect} className="font-[inherit]" />;
}

/** The sentences that follow the first one, each of which the fix can have or not. */
const listFurtherSentences = (effects: FixEffects, limit: MovedLimit | undefined): string[] => {
  const otherFullNodes = effects.movedLimits.length - (limit ? 1 : 0);
  const newIssues = effects.issues.appeared.length;
  return [
    ...(otherFullNodes > 0
      ? [`${plural(otherFullNodes, "other node is", "other nodes are")} full too.`]
      : []),
    ...(newIssues > 0 ? [`This adds ${plural(newIssues, "issue", "issues")}.`] : []),
  ];
};

const writeMessage = (
  message: FixMessage,
  effects: FixEffects,
  onSelect: () => void,
): { title: ReactNode; body?: ReactNode } => {
  const { design, remainingIssue, sizedNodeIds, issues } = effects;

  switch (message.kind) {
    case "servesLess": {
      const { limit } = message;
      const isIssueThere = limit !== undefined && isIssueAt(limit.nodeId, remainingIssue, design);
      const further = [
        ...(remainingIssue && !isIssueThere ? ["This issue is not cleared."] : []),
        ...listFurtherSentences(effects, limit),
      ].join(" ");
      return {
        title: "Serves fewer requests than now",
        body: (limit !== undefined || further !== "") && (
          <>
            {limit && (
              <>
                <NodeInText nodeId={limit.nodeId} onSelect={onSelect} />{" "}
                {sizedNodeIds.has(limit.nodeId) ? "is still full" : "is full next"} and refuses{" "}
                {formatErrorRateOf(limit, limit.refusedShare)} of its requests
                {isIssueThere && ", so this issue moves there"}.{" "}
              </>
            )}
            {further}
          </>
        ),
      };
    }
    case "servesLessAtHigherLoad":
      return {
        title: "Serves less when traffic grows",
        body: [
          describeHigherLoadLoss(message.loss),
          ...(remainingIssue ? ["This issue is not cleared."] : []),
        ].join(" "),
      };
    case "movesLimit": {
      const { nodeId, refusedShare } = message.limit;
      const refusedText = formatErrorRateOf(message.limit, refusedShare);
      const isStillFull = sizedNodeIds.has(nodeId);
      const isIssueThere = isIssueAt(nodeId, remainingIssue, design);
      const refusal = `It ${isStillFull ? "still" : "then"} refuses ${refusedText} of its requests`;
      return {
        title: (
          <>
            <NodeInText nodeId={nodeId} onSelect={onSelect} />{" "}
            {isStillFull ? "is still full" : "is full next"}
          </>
        ),
        body: [
          `${refusal}${isIssueThere ? ", so this issue moves there" : ""}.`,
          ...(remainingIssue && !isIssueThere ? ["This issue is not cleared."] : []),
          ...listFurtherSentences(effects, message.limit),
        ].join(" "),
      };
    }
    case "losesMessages": {
      const { nodeId, share, beforeShare } = message.loss;
      const percent = `${String(Math.round(share * 100))}%`;
      const percentBefore = `${String(Math.round(beforeShare * 100))}%`;
      return {
        title: "This moves the limit and does not remove it",
        body: (
          <>
            Then {percent} of the messages to <NodeInText nodeId={nodeId} onSelect={onSelect} /> are
            not delivered ({percentBefore} now).{" "}
            {listFurtherSentences(effects, undefined).join(" ")}
          </>
        ),
      };
    }
    case "keepsIssue":
      return {
        title: "This issue is not cleared",
        body: <RemainingPlaces issue={message.issue} effects={effects} onSelect={onSelect} />,
      };
    case "makesLarge": {
      const { nodeId, times, cause } = message.size;
      return {
        title: (
          <>
            <NodeInText nodeId={nodeId} onSelect={onSelect} /> gets {Math.round(times)} times larger
          </>
        ),
        body: `Check first that ${LARGE_SIZE_CAUSE[cause]} is right.`,
      };
    }
    case "failsElsewhere": {
      const { share, subject } = message.failure;
      const place = toLinkedSubject(subject.kind, subject.id);
      return {
        title: "Requests still fail",
        body: (
          <>
            With this fix, {formatErrorRate(share)} of the requests still fail, most of them at{" "}
            <SubjectLink subject={place} onSelect={onSelect} className="font-[inherit]" />.
          </>
        ),
      };
    }
    case "addsIssues":
      return {
        title: `This adds ${plural(issues.appeared.length, "issue", "issues")}`,
        body: `${NAME_LIST.format(issues.appeared.map((issue) => issue.title))}.`,
      };
  }
};

/** Where the issue is after the fix: its first place as a link, and how many more there are. */
function RemainingPlaces({ issue, effects, onSelect }: RemainingPlacesProps) {
  const [first, ...others] = issue.subjects;
  if (!first) return null;
  const place = toLinkedSubject(first.kind, first.id);

  return (
    <>
      It is now on <SubjectLink subject={place} onSelect={onSelect} className="font-[inherit]" />
      {others.length > 0 && ` and ${plural(others.length, "other place", "other places")}`}.{" "}
      {listFurtherSentences(effects, undefined).join(" ")}
    </>
  );
}
