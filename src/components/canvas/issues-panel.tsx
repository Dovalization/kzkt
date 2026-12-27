"use client";

import { Fragment, type ReactNode, type Ref, useRef, useState } from "react";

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
import { findBottomPanelTab } from "./find-bottom-panel-tab";
import { useFindings, useFindingsWithheld, useIgnoredIssues } from "./findings-provider";
import { FixAction, getFixLabel } from "./fix-action";
import { ConfigLines, IgnoredGroup } from "./ignored-group";
import { useInteractionStore } from "./interaction-provider";
import { IssueExplanation } from "./issue-explanation";
import { rules } from "./registry";
import { SubjectLink } from "./subject-link";
import { useFileLinesByIgnore } from "./use-file-lines-by-ignore";

import type { Rule, Severity } from "kzkt/registry/rule";
import type { Finding, FindingSubject } from "kzkt/simulation/output";

/**
 * What the rules noticed, one line for each issue. An issue on one node or call has its name beside
 * the title, and an issue on several says how many and opens to name them.
 */

interface IssueLineProps {
  finding: Finding;
  onShow: () => void;
}

interface SeverityOrFixProps {
  finding: Finding;
  /** Absent for a finding of the solver, which has no rule. */
  rule: Rule | undefined;
  fixRef: Ref<HTMLButtonElement>;
}

interface RuleReferenceProps {
  finding: Finding;
  /** The words of the fix, where the rule offers one. */
  fixLabel: string | undefined;
  onFix: () => void;
}

interface RowExplanationProps extends RuleReferenceProps {
  onClose: () => void;
}

interface IssuePlaceProps {
  finding: Finding;
  onSelect: () => void;
}

interface AlsoFailingProps {
  nodeIds: readonly string[];
}

interface IssueRowProps {
  finding: Finding;
  onShow: () => void;
  /** What the fix reaches, where the row stands under one subject of several: "on 3 nodes". */
  reach?: string | undefined;
  /** Where the issue is, after the ⓘ, for a list that no heading names. */
  place?: ReactNode;
  className?: string;
}

/** Selects what a finding is about, which the inspector then shows. */
export function useShowFinding(): (finding: Finding) => void {
  const interaction = useInteractionStore();

  return (finding: Finding) => {
    interaction.getState().setSelection({
      nodes: new Set(
        finding.subjects.filter((subject) => subject.kind === "node").map((subject) => subject.id),
      ),
      edges: new Set(
        finding.subjects.filter((subject) => subject.kind === "edge").map((subject) => subject.id),
      ),
      groups: new Set(),
    });
  };
}

export function IssuesPanel() {
  const findings = useFindings();
  const isWithheld = useFindingsWithheld();
  const show = useShowFinding();
  const { ignoredSlips, ...fileLines } = useFileLinesByIgnore();
  const ignored = useIgnoredIssues();
  const hasFileLines = fileLines.slips.length > 0;
  const ignoredCount = ignored.findings.length + ignoredSlips.length;
  const hasConfigLines = ignored.problem !== undefined || ignored.notices.length > 0;
  const hasNothingToCount = findings.length === 0 && !hasFileLines;

  /*
   * Not `null`, unlike the popover this replaces. A tab that vanishes is a tab
   * you cannot find, and "nothing is wrong" is worth being told once you have
   * asked.
   *
   * **Two empty states, because an empty list has two meanings and only one of
   * them is "nothing is wrong".** A scenario withholds its findings, and the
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

  const toLine = (finding: Finding) => (
    <IssueLine
      key={finding.ruleId}
      finding={finding}
      onShow={() => {
        show(finding);
      }}
    />
  );

  return (
    <div className="flex flex-col py-1">
      {hasNothingToCount && <p className={NO_ISSUES_CLASS}>No issues at the current traffic.</p>}
      {findings.map(toLine)}
      {hasFileLines && <FileGroup {...fileLines} />}
      {ignoredCount > 0 && (
        <IgnoredGroup count={ignoredCount}>
          {ignored.findings.map(toLine)}
          {ignoredSlips.map((slip) => {
            const rowKey = slip.keyPath.join("/");
            return <FileRow key={rowKey} {...fileLines} slip={slip} />;
          })}
        </IgnoredGroup>
      )}
      <ConfigLines problem={ignored.problem} notices={ignored.notices} />
    </div>
  );
}

const NO_ISSUES_CLASS = "px-3 py-6 text-sm leading-relaxed text-muted-foreground";

/** A name beside a title is quieter than the title. */
const SUBJECT_CLASS = "min-w-0 font-normal text-muted-foreground";

/** "5 calls", or "1 node, 2 calls". */
const countSubjects = (subjects: readonly FindingSubject[]): string => {
  const nodeCount = subjects.filter((subject) => subject.kind === "node").length;
  const callCount = subjects.length - nodeCount;
  return [
    ...(nodeCount > 0 ? [plural(nodeCount, "node", "nodes")] : []),
    ...(callCount > 0 ? [plural(callCount, "call", "calls")] : []),
  ].join(", ");
};

const toSubjectLinks = (subjects: readonly FindingSubject[]) =>
  subjects.map((subject) => ({
    key: `${subject.kind}:${subject.id}`,
    linked: toLinkedSubject(subject.kind, subject.id),
  }));

function IssueLine({ finding, onShow }: IssueLineProps) {
  const [isOpen, setIsOpen] = useState(false);
  const links = toSubjectLinks(finding.subjects);
  const [only] = links;
  const count = countSubjects(finding.subjects);

  const toggle = () => {
    setIsOpen((wasOpen) => !wasOpen);
  };
  const oneSubject = only && <SubjectLink subject={only.linked} className={SUBJECT_CLASS} />;
  const severalSubjects = (
    <button
      type="button"
      aria-expanded={isOpen}
      aria-label={`${count}: ${finding.title.toLowerCase()}`}
      onClick={toggle}
      className="focus-ring inline-flex shrink-0 items-center gap-1 rounded-sm text-sm text-muted-foreground"
    >
      {count}
      <ChevronRight aria-hidden className={cn("size-3.5", isOpen && "rotate-90")} />
    </button>
  );
  const place = links.length > 1 ? severalSubjects : oneSubject;

  return (
    <div>
      <IssueRow
        finding={finding}
        onShow={onShow}
        place={place && <span className="ml-2 flex min-w-0 text-sm">{place}</span>}
        className="pl-3"
      />
      {finding.alsoFailing && <AlsoFailing nodeIds={finding.alsoFailing} />}
      {isOpen && links.length > 1 && (
        <ul className="flex flex-col items-start gap-1 pt-0.5 pr-3 pb-1.5 pl-9 text-sm">
          {links.map(({ key, linked }) => (
            <li key={key} className="max-w-full min-w-0">
              <SubjectLink subject={linked} className={SUBJECT_CLASS} />
            </li>
          ))}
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
function SeverityOrFix({ finding, rule, fixRef }: SeverityOrFixProps) {
  const Icon = SEVERITY_ICON[finding.severity];
  const severity = (
    <Icon
      aria-hidden
      className={cn("size-3.5 shrink-0", TEXT_TONE[SEVERITY_COLOUR[finding.severity]])}
    />
  );

  const fixLabel = getFixLabel(rule, finding);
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
        finding={finding}
        rule={rule}
        findFocusAfterApply={findBottomPanelTab}
        trigger={
          <button
            ref={fixRef}
            type="button"
            aria-label={`${fixLabel} for ${finding.title.toLowerCase()}`}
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
export function IssueRow({ finding, onShow, reach, place, className }: IssueRowProps) {
  const rule = rules.find((candidate) => candidate.id === finding.ruleId);
  const fixLabel = getFixLabel(rule, finding);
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
      <SeverityOrFix finding={finding} rule={rule} fixRef={fixRef} />

      <button
        type="button"
        onClick={onShow}
        className="focus-ring min-w-0 truncate text-left text-sm text-foreground"
      >
        {finding.title}
      </button>
      {reach && <span className="shrink-0 text-xs text-muted-foreground-subtle">{reach}</span>}

      <RuleReference finding={finding} fixLabel={fixLabel} onFix={handleFix} />
      {place}
    </div>
  );
}

/** The ⓘ of a row: what the issue is, where, what it means, how to fix it and its fix. */
function RuleReference({ finding, fixLabel, onFix }: RuleReferenceProps) {
  const ring = WINDOW_RING_TONE[SEVERITY_COLOUR[finding.severity]];

  return (
    <InfoPopover
      buttonLabel={`Why ${finding.title.toLowerCase()}`}
      popoverLabel={finding.title}
      popoverClassName={cn("max-h-(--available-height) w-96 gap-0 overflow-y-auto p-0", ring)}
    >
      {(close) => (
        <RowExplanation finding={finding} fixLabel={fixLabel} onFix={onFix} onClose={close} />
      )}
    </InfoPopover>
  );
}

/** The explanation in the popover, where a link and the fix both close it. */
function RowExplanation({ finding, fixLabel, onFix, onClose }: RowExplanationProps) {
  const place = <IssuePlace finding={finding} onSelect={onClose} />;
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

  return (
    <IssueExplanation
      severity={finding.severity}
      title={finding.title}
      message={finding.message}
      place={place}
      meaning={finding.meaning}
      howToFix={finding.howToFix}
      fix={fix}
    />
  );
}

/** The nodes and edges that an issue is on, each as a link. */
function IssuePlace({ finding, onSelect }: IssuePlaceProps) {
  return toSubjectLinks(finding.subjects).map(({ key, linked }, index) => (
    <Fragment key={key}>
      {index > 0 && ", "}
      <SubjectLink subject={linked} onSelect={onSelect} />
    </Fragment>
  ));
}
