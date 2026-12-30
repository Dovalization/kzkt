"use client";

import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";

import { CONFIG_FILE } from "kzkt/cli/config";
import {
  ChevronRight,
  CircleX,
  EyeOff,
  FlagTriangleRight,
  TriangleExclamationPoint,
  Wrench,
} from "lucide-react";

import { toLinkedSubject } from "@/board/subject-links";
import { Button } from "@/components/ui/button";
import { InfoPopover } from "@/components/ui/info-hint";
import { SEVERITY_COLOUR, TEXT_TONE, WINDOW_RING_TONE } from "@/shared/lib/colours";
import { plural } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { FileGroup, FileRow } from "./file-group";
import { FileName } from "./file-name";
import { findBottomPanelTab } from "./find-bottom-panel-tab";
import { findFocusForSelection } from "./find-selection-actions";
import { FixAction, getFixLabel } from "./fix-action";
import { IgnoreIssueTrigger, StayReason } from "./ignore-controls";
import { ConfigLines, IgnoredBy, IgnoredGroup } from "./ignored-group";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { IssueExplanation } from "./issue-explanation";
import { useIgnoredIssues, useIssues, useIssuesWithheld } from "./issues-provider";
import { rules } from "./registry";
import { PAST_SUBJECT_ICON } from "./subject-icon-classes";
import { SubjectLink } from "./subject-link";
import { useFileLinesByIgnore } from "./use-file-lines-by-ignore";

import type { Rule, Severity } from "kzkt/registry/rule";
import type { Issue, IssueSubject } from "kzkt/simulation/output";

/**
 * What the rules noticed, one line for each issue. An issue on one node or call has its name beside
 * the title, and an issue on several says how many and opens to name them.
 */

/** Opens the list of an issue's places, and returns where the focus goes. */
type ListOpener = () => HTMLElement | null;

interface IssueLineProps {
  issue: Issue;
  onShow: () => void;
  /** A line of the group "Ignored", which has nothing to switch off. */
  isIgnored?: boolean;
  /** What follows the places, in the group "Ignored". */
  after?: ReactNode;
}

interface ChangedRulesProps {
  /** How many of the rows have a rule that the config file raised or lowered. */
  count: number;
}

interface SeverityOrFixProps {
  issue: Issue;
  /** Absent for an issue of the solver, which has no rule. */
  rule: Rule | undefined;
  fixRef: Ref<HTMLButtonElement>;
}

interface RuleReferenceProps {
  issue: Issue;
  at?: IssueSubject | undefined;
  isIgnored?: boolean | undefined;
  /** The words of the fix, where the rule offers one. */
  fixLabel: string | undefined;
  onFix: () => void;
  /** Where the card's ignore trigger stands, and what opens the list of places. */
  triggerPlace?: IssueSubject | undefined;
  onChooseSingle?: ListOpener | undefined;
}

interface RowExplanationProps extends RuleReferenceProps {
  onClose: () => void;
}

interface IssuePlaceProps {
  issue: Issue;
  onSelect: () => void;
  /** The place that the card was opened at, which is listed first. */
  first: IssueSubject | undefined;
}

interface AlsoFailingProps {
  nodeIds: readonly string[];
}

interface IssueRowProps {
  issue: Issue;
  onShow: () => void;
  /** What the fix reaches, where the row stands under one subject of several: "on 3 nodes". */
  reach?: string | undefined;
  /** Where the issue is, after the ⓘ, for a list that no heading names. */
  place?: ReactNode;
  /** The node or call that the list is of. The card then switches the rule off there. */
  at?: IssueSubject | undefined;
  /** A switched-off issue has no ignore trigger. */
  isIgnored?: boolean | undefined;
  /** Opens the list of places, where the issue has several and the line shows none. */
  onChooseSingle?: ListOpener | undefined;
  className?: string;
}

/** Selects what an issue is about, which the inspector then shows. */
export function useShowIssue(): (issue: Issue) => void {
  const interaction = useInteractionStore();

  return (issue: Issue) => {
    interaction.getState().setSelection({
      nodes: new Set(
        issue.subjects.filter((subject) => subject.kind === "node").map((subject) => subject.id),
      ),
      edges: new Set(
        issue.subjects.filter((subject) => subject.kind === "edge").map((subject) => subject.id),
      ),
      groups: new Set(),
    });
  };
}

export function IssuesPanel() {
  const issues = useIssues();
  const isWithheld = useIssuesWithheld();
  const show = useShowIssue();
  const { ignoredSlips, ...fileLines } = useFileLinesByIgnore();
  const ignored = useIgnoredIssues();
  const hasFileLines = fileLines.slips.length > 0;

  const ignoredRows = toIgnoredRows(ignored.issues, ignored.wholeRuleIds);
  const fromConfigCount = ignoredRows.filter(({ issue }) =>
    ignored.ruleIds.has(issue.ruleId),
  ).length;
  const ignoredCount = ignoredRows.length + ignoredSlips.length;
  const hasConfigLines =
    ignored.problem !== undefined || ignored.notices.length > 0 || ignored.designNotes.length > 0;
  const hasNothingToCount = issues.length === 0 && !hasFileLines;
  const changedCount = issues.filter((issue) => issue.ruleSeverity !== undefined).length;

  /*
   * Not `null`, unlike the popover this replaces. A tab that vanishes is a tab
   * you cannot find, and "nothing is wrong" is worth being told once you have
   * asked.
   *
   * **Two empty states, because an empty list has two meanings and only one of
   * them is "nothing is wrong".** A scenario withholds its issues, and the
   * gate hands every surface the same `[]` it hands a clean design — which is
   * right for a mark that simply is not drawn, and wrong here, where the
   * absence becomes a sentence. Saying "no rule fired" to somebody looking at a
   * store at 318% tells them the ruleset is weak, in the one place the exercise
   * is trying to teach the opposite.
   */
  const isEmpty = hasNothingToCount && ignoredCount === 0 && !hasConfigLines;
  if (isEmpty) {
    /*
     * **Framed, where "nothing to report" is not**, and the asymmetry is the
     * signal. One of these is an absence and the other is a STATE somebody put
     * the panel into — so the withheld case gets the border, the icon and a
     * lead at full contrast, and the clean case stays a dim line nobody needs
     * to read twice. Styling them alike is how the previous copy managed to
     * look like an all-clear.
     *
     * `w-fit` because the panel is as wide as the board and this is prose: a
     * sentence stretched to 1500px reads as a banner rather than a message,
     * and the border stops looking like a border.
     */
    if (isWithheld) {
      return (
        <div className="m-3 flex w-fit max-w-prose items-start gap-3 rounded-sm border border-border/60 px-4 py-3">
          <EyeOff aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
          <div className="flex flex-col gap-1">
            <p className="text-sm font-semibold text-foreground">Issues are hidden in a scenario</p>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Working out what is wrong is the exercise. Submit to reveal them.
            </p>
          </div>
        </div>
      );
    }

    return <p className={NO_ISSUES_CLASS}>No issues at the current traffic.</p>;
  }

  const toLine = (issue: Issue) => (
    <IssueLine
      key={issue.ruleId}
      issue={issue}
      onShow={() => {
        show(issue);
      }}
    />
  );
  const toIgnoredLine = ({ key, issue, place }: IgnoredRow) => (
    <IssueLine
      key={key}
      issue={issue}
      onShow={() => {
        show(issue);
      }}
      isIgnored
      after={<IgnoredBy ruleId={issue.ruleId} title={issue.title} place={place} />}
    />
  );

  return (
    <div className="flex flex-col py-1">
      {hasNothingToCount && <p className={NO_ISSUES_CLASS}>No issues at the current traffic.</p>}
      {issues.map(toLine)}
      {changedCount > 0 && <ChangedRules count={changedCount} />}
      {hasFileLines && <FileGroup {...fileLines} />}
      {ignoredCount > 0 && (
        <IgnoredGroup count={ignoredCount} fromConfigCount={fromConfigCount}>
          {ignoredRows.map(toIgnoredLine)}
          {ignoredSlips.map((slip) => {
            const rowKey = slip.keyPath.join("/");
            return <FileRow key={rowKey} {...fileLines} slip={slip} />;
          })}
        </IgnoredGroup>
      )}
      <ConfigLines
        problem={ignored.problem}
        notices={ignored.notices}
        designNotes={ignored.designNotes}
      />
    </div>
  );
}

/** Under the rows, as the line of the group "Ignored": the app writes no config file. */
function ChangedRules({ count }: ChangedRulesProps) {
  return (
    <p className="px-3 pt-1 pb-1.5 text-xs text-muted-foreground">
      {plural(count, "rule", "rules")} changed in <FileName name={CONFIG_FILE} />
    </p>
  );
}

interface IgnoredRow {
  key: string;
  issue: Issue;
  /** The one node or call of a row that the design switched off there. */
  place: IssueSubject | undefined;
}

/**
 * A rule that is off everywhere is one row. A rule that the design switched off at places is a row
 * for each, so that each one is taken back alone.
 */
const toIgnoredRows = (issues: readonly Issue[], wholeRuleIds: ReadonlySet<string>): IgnoredRow[] =>
  issues.flatMap((issue): IgnoredRow[] => {
    const { ruleId, subjects, alsoFailing, ...rest } = issue;
    if (wholeRuleIds.has(ruleId)) return [{ key: ruleId, issue, place: undefined }];
    return subjects.map((place, index) => ({
      key: `${ruleId}:${place.id}`,
      issue: {
        ...rest,
        ruleId,
        subjects: [place],
        // The nodes that fail with the issue are said once.
        ...(index === 0 && alsoFailing && { alsoFailing }),
      },
      place,
    }));
  });

const NO_ISSUES_CLASS = "px-3 py-6 text-sm leading-relaxed text-muted-foreground";

const PLACES_ON_A_CARD = 5;

/** A name beside a title is quieter than the title. */
const SUBJECT_CLASS = "min-w-0 font-normal text-muted-foreground";

/** "5 calls", or "1 node, 2 calls". */
const countSubjects = (subjects: readonly IssueSubject[]): string => {
  const nodeCount = subjects.filter((subject) => subject.kind === "node").length;
  const callCount = subjects.length - nodeCount;
  return [
    ...(nodeCount > 0 ? [plural(nodeCount, "node", "nodes")] : []),
    ...(callCount > 0 ? [plural(callCount, "call", "calls")] : []),
  ].join(", ");
};

const toSubjectLinks = (subjects: readonly IssueSubject[]) =>
  subjects.map((subject) => ({
    key: `${subject.kind}:${subject.id}`,
    linked: toLinkedSubject(subject.kind, subject.id),
  }));

function IssueLine({ issue, onShow, isIgnored, after }: IssueLineProps) {
  const [isOpen, setIsOpen] = useState(false);
  const expanderRef = useRef<HTMLButtonElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const interaction = useInteractionStore();
  const links = toSubjectLinks(issue.subjects);
  const [only] = links;
  const count = countSubjects(issue.subjects);
  const isAskedToList =
    useInteraction((state) => state.placeListRuleId === issue.ruleId) && links.length > 1;
  if (isAskedToList && !isOpen) setIsOpen(true);

  // Once the list is drawn, so that the line can be scrolled to with its places.
  useEffect(() => {
    if (!isAskedToList || !isOpen) return;
    expanderRef.current?.focus({ preventScroll: true });
    lineRef.current?.scrollIntoView({ block: "nearest" });
    interaction.getState().clearPlaceList();
  }, [isAskedToList, isOpen, interaction]);

  const toggle = () => {
    setIsOpen((wasOpen) => !wasOpen);
  };
  const oneSubject = only && <SubjectLink subject={only.linked} className={SUBJECT_CLASS} />;
  const severalSubjects = (
    <button
      ref={expanderRef}
      type="button"
      aria-expanded={isOpen}
      aria-label={`${count}: ${issue.title.toLowerCase()}`}
      onClick={toggle}
      className="focus-ring inline-flex shrink-0 items-center gap-1 rounded-sm text-sm text-muted-foreground"
    >
      {count}
      <ChevronRight aria-hidden className={cn("size-3.5", isOpen && "rotate-90")} />
    </button>
  );
  const place = links.length > 1 ? severalSubjects : oneSubject;

  return (
    <div ref={lineRef}>
      <IssueRow
        issue={issue}
        onShow={onShow}
        onChooseSingle={
          links.length > 1 && !isOpen
            ? () => {
                setIsOpen(true);
                // The count stays, where the card and its trigger go.
                return expanderRef.current;
              }
            : undefined
        }
        place={
          <>
            {place && <span className="ml-2 flex min-w-0 text-sm">{place}</span>}
            {after}
          </>
        }
        isIgnored={isIgnored}
        className="pl-3"
      />
      {issue.alsoFailing && <AlsoFailing nodeIds={issue.alsoFailing} />}
      {isOpen && links.length > 1 && (
        <ul className="flex flex-col items-start gap-1 pt-0.5 pr-3 pb-1.5 pl-9 text-sm">
          {links.map(({ key, linked }, index) => {
            const subject = issue.subjects[index];
            return (
              <li key={key} className="group/row flex max-w-full min-w-0 items-center gap-1">
                <SubjectLink subject={linked} className={SUBJECT_CLASS} />
                {subject && !isIgnored && (
                  <IgnoreIssueTrigger
                    issue={issue}
                    place={subject}
                    findFocusAfter={findBottomPanelTab}
                    isOnTheRow
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The nodes that fail only because of this issue, which have no line of their own. */
function AlsoFailing({ nodeIds }: AlsoFailingProps) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-1 pr-3 pb-1 pl-9 text-xs text-muted-foreground">
      Also failing:
      {nodeIds.map((nodeId, index) => {
        const subject = toLinkedSubject("node", nodeId);
        return (
          <span key={nodeId} className="inline-flex min-w-0">
            <SubjectLink subject={subject} className={SUBJECT_CLASS} />
            {index < nodeIds.length - 1 && ","}
          </span>
        );
      })}
    </p>
  );
}

/**
 * One slot, two meanings: at rest the severity, and with the pointer on the row what can be done about
 * it. They are the same 16 pixels, so nothing shifts when the wrench appears.
 */
function SeverityOrFix({ issue, rule, fixRef }: SeverityOrFixProps) {
  const Icon = SEVERITY_ICON[issue.severity];
  const severity = (
    <Icon
      aria-hidden
      className={cn("size-3.5 shrink-0", TEXT_TONE[SEVERITY_COLOUR[issue.severity]])}
    />
  );

  const fixLabel = getFixLabel(rule, issue);
  // The same slot with a wrench and without one, so that the titles start at one column.
  if (fixLabel === undefined) {
    return (
      <span className="inline-flex size-4 shrink-0 items-center justify-center">{severity}</span>
    );
  }

  return (
    <span className="relative inline-flex size-4 shrink-0 items-center justify-center">
      <span className="absolute transition-opacity group-hover/row:opacity-0">{severity}</span>

      <FixAction
        issue={issue}
        rule={rule}
        findFocusAfterApply={findBottomPanelTab}
        trigger={
          <button
            ref={fixRef}
            type="button"
            aria-label={`${fixLabel} for ${issue.title.toLowerCase()}`}
            className="focus-ring absolute inset-0 inline-flex items-center justify-center rounded-sm text-foreground opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100"
          >
            <Wrench aria-hidden viewBox="2.17 1.08 20.75 20.75" className="size-3.5" />
          </button>
        }
      />
    </span>
  );
}

/** The two shapes a severity takes, matching the ramp every other surface reads. */
export const SEVERITY_ICON: Record<Severity, typeof CircleX> = {
  error: CircleX,
  warn: TriangleExclamationPoint,
  info: FlagTriangleRight,
};

/**
 * One line, and it stays one line.
 *
 * The claim, then the ⓘ named "Why", which opens the rule's two texts and shows the rule id for
 * copying. Nothing is right-aligned: the panel is as wide as the board,
 * and `margin-left: auto` reads as alignment at 384px and as abandonment at
 * 1400.
 *
 * The row is a `div` rather than a button, because it contains one: pressing
 * the claim selects the subjects, pressing the rule id opens the reasoning, and
 * a button inside a button is neither valid nor operable by keyboard.
 */
export function IssueRow({
  issue,
  onShow,
  reach,
  place,
  at,
  isIgnored,
  onChooseSingle,
  className,
}: IssueRowProps) {
  const rule = rules.find((candidate) => candidate.id === issue.ruleId);
  // The trigger stands at the node or call of the list, or at the only one of the issue.
  const atSubject = issue.subjects.find(({ kind, id }) => kind === at?.kind && id === at.id);
  const triggerPlace = atSubject ?? (issue.subjects.length === 1 ? issue.subjects[0] : undefined);
  const findFocusAfter = at === undefined ? findBottomPanelTab : findFocusForSelection;
  const fixLabel = getFixLabel(rule, issue);
  // The row's wrench owns the fix, so its dialog outlives the popover that also offers it.
  const fixRef = useRef<HTMLButtonElement>(null);
  const handleFix = () => {
    fixRef.current?.focus();
    fixRef.current?.click();
  };

  return (
    <div
      className={cn(
        "group/row flex w-full items-center gap-2 py-1 pr-3 pl-6 hover:bg-accent/40",
        className,
      )}
    >
      <SeverityOrFix issue={issue} rule={rule} fixRef={fixRef} />

      <button
        type="button"
        onClick={onShow}
        className="focus-ring min-w-0 truncate text-left text-sm text-foreground"
      >
        {issue.title}
      </button>
      {reach && <span className="shrink-0 text-xs text-muted-foreground-subtle">{reach}</span>}

      <RuleReference
        issue={issue}
        fixLabel={fixLabel}
        onFix={handleFix}
        at={at}
        isIgnored={isIgnored}
        triggerPlace={triggerPlace}
        onChooseSingle={onChooseSingle}
      />
      {place}
      {!isIgnored && (
        <IgnoreIssueTrigger
          issue={issue}
          place={triggerPlace}
          onChooseSingle={onChooseSingle}
          findFocusAfter={findFocusAfter}
          isOnTheRow
        />
      )}
    </div>
  );
}

/** The ⓘ of a row: what the issue is, where, what it means, how to fix it and its fix. */
function RuleReference({ issue, ...card }: RuleReferenceProps) {
  const ring = WINDOW_RING_TONE[SEVERITY_COLOUR[issue.severity]];

  return (
    <InfoPopover
      buttonLabel={`Why ${issue.title.toLowerCase()}`}
      popoverLabel={issue.title}
      popoverClassName={cn("max-h-(--available-height) w-96 gap-0 overflow-y-auto p-0", ring)}
    >
      {(close) => <RowExplanation issue={issue} {...card} onClose={close} />}
    </InfoPopover>
  );
}

/** The explanation in the popover, where a link, the fix and the ignore trigger all close it. */
function RowExplanation({
  issue,
  fixLabel,
  onFix,
  onClose,
  at,
  isIgnored,
  triggerPlace,
  onChooseSingle,
}: RowExplanationProps) {
  const place = <IssuePlace issue={issue} onSelect={onClose} first={at} />;
  const handleFixPress = () => {
    onClose();
    onFix();
  };
  const fix =
    fixLabel === undefined ? undefined : (
      <Button variant="outline" size="sm" onClick={handleFixPress}>
        {fixLabel}
      </Button>
    );
  const handleChooseSingle =
    onChooseSingle === undefined
      ? undefined
      : () => {
          onClose();
          return onChooseSingle();
        };
  const titleAction = isIgnored ? undefined : (
    <IgnoreIssueTrigger
      issue={issue}
      place={triggerPlace}
      onChooseSingle={handleChooseSingle}
      onIgnored={onClose}
      findFocusAfter={at === undefined ? findBottomPanelTab : findFocusForSelection}
    />
  );
  const foot = (
    <div className="flex w-full items-center justify-between gap-2">
      {!isIgnored && <StayReason ruleId={issue.ruleId} />}
      {fix && <div className="ml-auto">{fix}</div>}
    </div>
  );

  return (
    <IssueExplanation
      severity={issue.severity}
      ruleSeverity={issue.ruleSeverity}
      title={issue.title}
      message={issue.message}
      place={place}
      meaning={issue.meaning}
      howToFix={issue.howToFix}
      fix={foot}
      titleAction={titleAction}
    />
  );
}

/** The places of an issue with the one that the card was opened at in front. */
const buildPlacesInOrder = (
  subjects: readonly IssueSubject[],
  first: IssueSubject | undefined,
): IssueSubject[] => {
  const isFirst = ({ kind, id }: IssueSubject) => kind === first?.kind && id === first.id;
  return [...subjects.filter(isFirst), ...subjects.filter((subject) => !isFirst(subject))];
};

/**
 * The nodes and edges that an issue is on, each as a link on a line of its own. A long list stops,
 * and its last line opens the whole one in the Issues panel.
 */
function IssuePlace({ issue, onSelect, first }: IssuePlaceProps) {
  const interaction = useInteractionStore();
  const links = toSubjectLinks(buildPlacesInOrder(issue.subjects, first));
  const [only] = links;
  if (links.length === 1 && only) return <SubjectLink subject={only.linked} onSelect={onSelect} />;

  // One place over the limit is shown: "and 1 more" would take the same line.
  const shownLinks = links.length > PLACES_ON_A_CARD + 1 ? links.slice(0, PLACES_ON_A_CARD) : links;
  const hiddenCount = links.length - shownLinks.length;
  const listAll = () => {
    onSelect();
    interaction.getState().requestPlaceList(issue.ruleId);
  };

  return (
    <ul className="flex flex-col items-start gap-1">
      {shownLinks.map(({ key, linked }) => (
        <li key={key} className="max-w-full min-w-0 wrap-anywhere">
          <SubjectLink subject={linked} onSelect={onSelect} />
        </li>
      ))}
      {hiddenCount > 0 && (
        <li className={PAST_SUBJECT_ICON}>
          <button
            type="button"
            onClick={listAll}
            className="focus-ring inline-flex items-center gap-1 rounded-sm text-muted-foreground hover:text-foreground"
          >
            and {hiddenCount} more
            <ChevronRight aria-hidden className="size-3.5" />
          </button>
        </li>
      )}
    </ul>
  );
}
