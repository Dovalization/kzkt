"use client";

import { CircleX, TriangleAlert } from "lucide-react";

import { SEVERITY_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { useDesign } from "./design-provider";
import { useFindings } from "./findings-provider";
import { useInteractionStore } from "./interaction-provider";
import { edgeLabel, nodeLabel } from "./node-label";
import { components } from "./registry";

import type { Severity } from "@/registry/rule";
import type { Finding, FindingSubject } from "@/simulation/output";

/**
 * What the rules noticed, filed under the thing they noticed it about.
 *
 * Grouped by SUBJECT rather than by rule or by severity, because the subject is
 * where you would go to act on it — two findings on one edge are one place to
 * look. The consequence, accepted at the gate: a finding naming several
 * subjects is listed under each of them, unmarked, exactly as an editor lists
 * one lint rule firing in three files. Nothing cross-references the copies and
 * nothing needs to — pressing any of them selects every subject, and the board
 * lights all of them up.
 *
 * `docs/MILESTONE-18.md` has the twelve arrangements this replaced.
 */

/** A subject, and everything filed under it. */
interface IssueGroup {
  key: string;
  label: string;
  kind: FindingSubject["kind"];
  findings: Finding[];
}

/**
 * One group per subject, in the order the subjects are first mentioned.
 *
 * Findings arrive ranked, so first-mention order puts the group holding the
 * worst finding at the top without sorting the groups themselves — which would
 * need a second opinion about what makes one subject worse than another.
 */
const groupBySubject = (
  findings: readonly Finding[],
  label: (subject: FindingSubject) => string,
): IssueGroup[] => {
  const groups = new Map<string, IssueGroup>();

  findings.forEach((finding) => {
    finding.subjects.forEach((subject) => {
      const key = `${subject.kind}:${subject.id}`;
      const existing = groups.get(key);

      if (existing) existing.findings.push(finding);
      else
        groups.set(key, {
          key,
          label: label(subject),
          kind: subject.kind,
          findings: [finding],
        });
    });
  });

  return [...groups.values()];
};

interface SubjectGroupProps {
  group: IssueGroup;
  onShow: (finding: Finding) => void;
}

interface IssueRowProps {
  finding: Finding;
  onShow: () => void;
}

export function IssuesPanel() {
  // The two slices the labels read, rather than the document. Subscribing to
  // the whole design would re-render this list on every command — `node-label`
  // makes the same argument, and it is why it takes `Pick<Design, "nodes">`.
  const nodes = useDesign((state) => state.design.nodes);
  const edges = useDesign((state) => state.design.edges);
  const findings = useFindings();
  const interaction = useInteractionStore();

  const groups = groupBySubject(findings, (subject) =>
    subject.kind === "edge"
      ? edgeLabel(subject.id, { nodes, edges }, components)
      : nodeLabel(subject.id, { nodes }, components),
  );

  const show = (finding: Finding) => {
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

  // Not `null`, unlike the popover this replaces. A tab that vanishes is a tab
  // you cannot find, and "nothing is wrong" is worth being told once you have
  // asked.
  if (groups.length === 0) {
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
        The subject names itself and says how much is filed here. No dim path
        beside it: `nodeLabel` already falls back from a node's own label to the
        registry's name for it, so a second string would be the same data one
        rung down.
      */}
      <div className="flex items-center gap-2 px-3 py-1.5">
        <span className="truncate font-mono text-xs text-foreground">{group.label}</span>
        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1.5 font-mono text-2xs text-muted-foreground">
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

/** The two shapes a severity takes, matching the ramp every other surface reads. */
const SEVERITY_ICON: Record<Severity, typeof CircleX> = {
  error: CircleX,
  warn: TriangleAlert,
  info: TriangleAlert,
};

/**
 * One line, and it stays one line.
 *
 * The claim, then the rule that made it in parentheses — real provenance, since
 * `sync.no-timeout-into-saturated` is a file in `registry/rules` with an
 * `explain` in it. Nothing is right-aligned: the panel is as wide as the board,
 * and `margin-left: auto` reads as alignment at 384px and as abandonment at
 * 1400.
 */
function IssueRow({ finding, onShow }: IssueRowProps) {
  const Icon = SEVERITY_ICON[finding.severity];

  return (
    <button
      type="button"
      onClick={onShow}
      className="focus-ring flex w-full items-center gap-2 py-1 pr-3 pl-6 text-left transition-colors hover:bg-accent/40 focus-visible:ring-inset"
    >
      <Icon
        aria-hidden
        className={cn("size-3.5 shrink-0", TEXT_TONE[SEVERITY_COLOUR[finding.severity]])}
      />
      <span className="truncate text-sm text-foreground">{finding.title}</span>
      <span className="shrink-0 font-mono text-2xs text-muted-foreground-subtle">
        ({finding.ruleId})
      </span>
    </button>
  );
}
