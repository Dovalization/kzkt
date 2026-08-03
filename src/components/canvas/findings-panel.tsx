"use client";

import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

import { useFindings } from "./findings-provider";
import { useInteractionStore } from "./interaction-provider";

import type { Finding, FindingSubject, Severity } from "@/engine/schema";

/**
 * What the tool noticed, ranked, and collapsed until asked.
 *
 * Pinned to the bottom of the sidebar rather than overlaid on the board. The
 * inspector is a sidebar and not a modal because you cannot occlude a system
 * while someone pokes it; a panel describing the graph fails the same test for
 * the same reason, so this expands upward over the inspector and never over the
 * canvas.
 *
 * Collapsed by default is the whole posture. `docs/DESIGN.md`: advisory must
 * not nag. What is always visible is one line — how many, how bad — and
 * everything else is a click away. A panel that opens itself is a panel that
 * gets closed for good.
 *
 * Hand-rolled rather than an accordion primitive. `button.tsx` is still the
 * only shadcn component in the tree, and a disclosure with two states does not
 * earn a dependency.
 */

const SEVERITY_DOT: Record<Severity, string> = {
  error: "bg-destructive",
  warn: "bg-warning",
  info: "bg-muted-foreground",
};

/** Severity order, and the plural. Highest first — the summary reads that way. */
const SEVERITY_NAMES: [Severity, string, string][] = [
  ["error", "error", "errors"],
  ["warn", "warning", "warnings"],
  ["info", "note", "notes"],
];

const plural = (count: number, one: string, many: string) =>
  `${String(count)} ${count === 1 ? one : many}`;

/** "1 error · 2 warnings", skipping the severities that did not fire. */
const summarise = (findings: readonly Finding[]): string =>
  SEVERITY_NAMES.map(([severity, one, many]): string => {
    const count = findings.filter((finding) => finding.severity === severity).length;
    return count > 0 ? plural(count, one, many) : "";
  })
    .filter(Boolean)
    .join(" · ");

/** "2 nodes", "1 edge", or both — what this finding is actually about. */
const describeSubjects = (subjects: readonly FindingSubject[]): string => {
  const nodes = subjects.filter((subject) => subject.kind === "node").length;
  const edges = subjects.length - nodes;

  return [
    nodes > 0 ? plural(nodes, "node", "nodes") : "",
    edges > 0 ? plural(edges, "edge", "edges") : "",
  ]
    .filter(Boolean)
    .join(" · ");
};

interface FindingRowProps {
  finding: Finding;
  isExpanded: boolean;
  onShow: () => void;
}

export function FindingsPanel() {
  const findings = useFindings();
  const interaction = useInteractionStore();
  const [isOpen, setIsOpen] = useState(false);
  const [expandedRuleId, setExpandedRuleId] = useState<string | undefined>(undefined);

  // Nothing to say, so nothing on screen. A permanent "0 findings" line is a
  // reassurance nobody asked for, and it costs the sidebar a row forever.
  if (findings.length === 0) return null;

  const worst = findings[0]?.severity ?? "info";

  const show = (finding: Finding) => {
    setExpandedRuleId(expandedRuleId === finding.ruleId ? undefined : finding.ruleId);

    // Selecting is what makes a finding an argument rather than an assertion:
    // it names subjects, and clicking it puts them under the inspector that
    // explains them. `Selection` is split by kind, which is why `subjects`
    // carries one.
    interaction.getState().setSelection({
      nodes: new Set(
        finding.subjects.filter((subject) => subject.kind === "node").map((subject) => subject.id),
      ),
      edges: new Set(
        finding.subjects.filter((subject) => subject.kind === "edge").map((subject) => subject.id),
      ),
    });
  };

  return (
    <Collapsible
      open={isOpen}
      onOpenChange={setIsOpen}
      render={
        <section className="flex max-h-[60%] min-h-0 shrink-0 flex-col border-t border-border" />
      }
    >
      <CollapsibleTrigger
        render={
          <button
            type="button"
            className="flex w-full shrink-0 items-center gap-2 px-4 py-2.5 text-left hover:bg-accent/40"
          />
        }
      >
        <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", SEVERITY_DOT[worst])} />
        <span className="text-sm text-foreground">
          {plural(findings.length, "finding", "findings")}
        </span>
        {/* The breakdown by severity, which the count alone cannot give: three
            warnings and three errors are the same number and not the same day. */}
        <Badge variant="outline" className="text-muted-foreground">
          {summarise(findings)}
        </Badge>
        <span className="ml-auto text-sm text-muted-foreground">{isOpen ? "Hide" : "Show"}</span>
      </CollapsibleTrigger>

      <CollapsibleContent className="min-h-0 overflow-y-auto border-t border-border">
        {findings.map((finding) => (
          <FindingRow
            key={finding.ruleId}
            finding={finding}
            isExpanded={expandedRuleId === finding.ruleId}
            onShow={() => {
              show(finding);
            }}
          />
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

function FindingRow({ finding, isExpanded, onShow }: FindingRowProps) {
  return (
    <div className="border-b border-border/60 last:border-b-0">
      <button
        type="button"
        onClick={onShow}
        className="flex w-full items-start gap-2 px-4 py-2 text-left hover:bg-accent/40"
      >
        <span
          aria-hidden
          className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", SEVERITY_DOT[finding.severity])}
        />
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-foreground">{finding.title}</span>
          <span className="block text-sm leading-snug text-muted-foreground">
            {finding.message}
          </span>
        </span>
        <span className="shrink-0 text-sm whitespace-nowrap text-muted-foreground/70">
          {describeSubjects(finding.subjects)}
        </span>
      </button>

      {/*
        The paragraph that teaches, on request. `explain` is the field the
        schema describes as "shown when the user asks why" — printing it in the
        row would make every finding four lines tall and the ranking pointless.
      */}
      {isExpanded && (
        <p className="px-4 pb-3 pl-8 text-sm leading-relaxed text-muted-foreground">
          {finding.explain}
        </p>
      )}
    </div>
  );
}
