"use client";

import { Fragment, type Ref, useRef } from "react";

import { CircleX, EyeOff, TriangleExclamationPoint, Wrench } from "lucide-react";

import { toLinkedSubject } from "@/board/subject-links";
import { Button } from "@/components/ui/button";
import { InfoPopover } from "@/components/ui/info-hint";
import { SEVERITY_COLOUR, TEXT_TONE, WINDOW_RING_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { findBottomPanelTab } from "./find-bottom-panel-tab";
import { useFindings, useFindingsWithheld } from "./findings-provider";
import { FixAction, getFixLabel } from "./fix-action";
import { useInteractionStore } from "./interaction-provider";
import { IssueExplanation } from "./issue-explanation";
import { rules } from "./registry";
import { SubjectLink } from "./subject-link";

import type { Rule, Severity } from "kzkt/registry/rule";
import type { Finding, FindingSubject } from "kzkt/simulation/output";

/**
 * What the rules noticed, filed under the thing they noticed it about.
 *
 * Grouped by SUBJECT rather than by rule or by severity, because the subject is where you would go to
 * act on it. A finding that names several subjects is listed once, under a heading that names all of
 * them, so the panel lists as many rows as the tab counts.
 */

/** A subject, and everything filed under it. */
interface IssueGroup {
  key: string;
  /** A node, or an edge, which the heading names by its ends. */
  subjects: FindingSubject[];
  findings: Finding[];
}

/**
 * One group per set of subjects, in the order the sets are first mentioned.
 *
 * Findings arrive ranked, so first-mention order puts the group holding the
 * worst finding at the top without sorting the groups themselves — which would
 * need a second opinion about what makes one subject worse than another.
 */
const buildIssueGroups = (findings: readonly Finding[]): IssueGroup[] => {
  const groups = new Map<string, IssueGroup>();

  findings.forEach((finding) => {
    const key = finding.subjects
      .map((subject) => `${subject.kind}:${subject.id}`)
      .sort()
      .join("|");
    const existing = groups.get(key);

    if (existing) existing.findings.push(finding);
    else groups.set(key, { key, subjects: finding.subjects, findings: [finding] });
  });

  return [...groups.values()];
};

interface SubjectGroupProps {
  group: IssueGroup;
  onShow: (finding: Finding) => void;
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

interface IssueRowProps {
  finding: Finding;
  onShow: () => void;
  /** What the fix reaches, where the row stands under one subject of several: "on 3 nodes". */
  reach?: string | undefined;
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

  const groups = buildIssueGroups(findings);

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
  if (groups.length === 0) {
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
     * and the border stops looking like a border. The finding rows below want
     * the full width for the opposite reason — they carry content at both ends.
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

    return (
      <p className="px-3 py-6 text-sm leading-relaxed text-muted-foreground">
        Nothing to report. No rule fired against this design at the traffic it is carrying.
      </p>
    );
  }

  return (
    <div className="flex flex-col py-1">
      {groups.map((group) => (
        <SubjectGroup key={group.key} group={group} onShow={show} />
      ))}
    </div>
  );
}

function SubjectGroup({ group, onShow }: SubjectGroupProps) {
  return (
    <div>
      {/*
        The subject names itself, wearing the marks the board draws it with, and
        says how much is filed here.
      */}
      <div className="flex items-center gap-2 px-3 py-1.5">
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium text-foreground">
          {group.subjects.map((subject, index) => (
            <span key={`${subject.kind}:${subject.id}`} className="min-w-0">
              <SubjectLink
                subject={
                  subject.kind === "node"
                    ? { kind: "node", nodeId: subject.id }
                    : { kind: "edge", edgeId: subject.id }
                }
              />
              {index < group.subjects.length - 1 && (
                <span className="text-muted-foreground-subtle">,</span>
              )}
            </span>
          ))}
        </span>
        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1.5 font-mono text-xs text-muted-foreground">
          {group.findings.length}
        </span>
      </div>

      {group.findings.map((finding) => (
        <IssueRow
          key={`${group.key}:${finding.ruleId}`}
          finding={finding}
          onShow={() => {
            onShow(finding);
          }}
        />
      ))}
    </div>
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
  if (fixLabel === undefined) return severity;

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
  info: TriangleExclamationPoint,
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
export function IssueRow({ finding, onShow, reach }: IssueRowProps) {
  const rule = rules.find((candidate) => candidate.id === finding.ruleId);
  const fixLabel = getFixLabel(rule, finding);
  // The row's wrench owns the fix, so its dialog outlives the popover that also offers it.
  const fixRef = useRef<HTMLButtonElement>(null);
  const handleFix = () => {
    fixRef.current?.focus();
    fixRef.current?.click();
  };

  return (
    <div className="group/row flex w-full items-center gap-2 py-1 pr-3 pl-6 hover:bg-accent/40">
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
  const subjects = finding.subjects.map((subject) => ({
    key: `${subject.kind}:${subject.id}`,
    linked: toLinkedSubject(subject.kind, subject.id),
  }));

  return subjects.map(({ key, linked }, index) => (
    <Fragment key={key}>
      {index > 0 && ", "}
      <SubjectLink subject={linked} onSelect={onSelect} />
    </Fragment>
  ));
}
