"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { backgroundTone, SEVERITY_COLOUR } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { useFindings } from "./findings-provider";
import { FixPreview } from "./fix-preview";
import { useInteractionStore } from "./interaction-provider";
import { rules } from "./registry";
import { StatusIcon } from "./status-icon";

import type { Severity } from "@/registry/rule";
import type { Finding, FindingSubject } from "@/simulation/output";

/**
 * What the tool noticed, ranked, and collapsed until asked — now a stat in
 * the simulation controls rather than a section pinned to the sidebar.
 *
 * ── Why it moved ──────────────────────────────────────────────
 *
 * The sidebar is selection-driven — it explains the one thing you clicked —
 * and findings are a claim about the whole design, the same reason the
 * traffic bar's own rps/p99/errors readout is a claim about the whole design
 * rather than about a node. It always sat oddly at the sidebar's own bottom
 * edge, a second "about everything" surface competing with the first. Beside
 * the system numbers it explains — a bad p99 and the finding that says why —
 * is where it was always answering the same question those numbers raise.
 *
 * ── Why a popover and not the old collapsible ────────────────
 *
 * `docs/DESIGN.md`'s "advisory must not nag" still holds — nothing here is
 * open by default, and a design with nothing to say renders nothing at all,
 * same as before. What changed is the shell: a collapsible needs a place to
 * push content into when it opens, which a sidebar has and a single-row
 * control bar does not. A popover gets the same disclosure — closed until
 * asked, one line normally, everything else a click away — without needing
 * the bar to grow underneath it.
 *
 * `side="bottom"`, which it was not while the bar sat under the board: opening
 * upward from the page's bottom edge was the only direction with room. The bar
 * is above the canvas now, so the panel hangs down over the board — which is
 * also where a reader is already looking.
 */

/** The severity's own place on the ramp, which is where every other severity surface reads it. */
const severityTone = (severity: Severity) => SEVERITY_COLOUR[severity];

/**
 * Brighter at rest, settling once engaged — the disc is meant to catch the eye
 * before you have looked at it, and to stop insisting after you have.
 *
 * `variant={null}` is what lets this be three plain classes. A `ghost` button
 * brings its own `hover:bg-muted` and `dark:hover:bg-muted/50`, and a severity
 * colour then has to outrank two stacked variants to survive being hovered --
 * which is what four `!important`s and an inline `style` were doing here.
 * `cva` drops the variant entirely for `null`, defaults included, so there is
 * no competing declaration to beat and the base classes (focus ring, sizing,
 * disabled) still apply.
 */
const EMPHASIS = "brightness-110 hover:brightness-100 aria-expanded:brightness-100";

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

export function FindingsSummary() {
  const findings = useFindings();
  const interaction = useInteractionStore();
  const [expandedRuleId, setExpandedRuleId] = useState<string | undefined>(undefined);
  const [isOpen, setIsOpen] = useState(false);

  // Nothing to say, so nothing on screen — the same reasoning that kept a
  // permanent "0 findings" line out of the sidebar version.
  if (findings.length === 0) return null;

  const worst = findings[0]?.severity ?? "info";

  const show = (finding: Finding) => {
    setExpandedRuleId(expandedRuleId === finding.ruleId ? undefined : finding.ruleId);

    // Selecting is what makes a finding an argument rather than an assertion:
    // it names subjects, and clicking it puts them under the inspector that
    // explains them.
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

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger
        render={
          <Button
            variant={null}
            size="icon-xs"
            aria-label={`${plural(findings.length, "finding", "findings")} — click to view`}
            className={cn(
              "rounded-full text-background transition-[filter] duration-150",
              backgroundTone({ tone: severityTone(worst) }),
              EMPHASIS,
            )}
          />
        }
      >
        <StatusIcon severity={worst} aria-hidden className="size-3" />
      </PopoverTrigger>

      <PopoverContent
        aria-label="Findings"
        side="bottom"
        align="end"
        sideOffset={8}
        className="w-96 max-w-none flex-col gap-0 p-0"
      >
        <header className="flex items-center gap-2 border-b border-border px-3 py-2.5">
          <span
            aria-hidden
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              backgroundTone({ tone: severityTone(worst) }),
            )}
          />
          <span className="text-sm text-foreground">
            {plural(findings.length, "finding", "findings")}
          </span>
          {/* The breakdown by severity, which the count alone cannot give: three
              warnings and three errors are the same number and not the same day. */}
          <span className="ml-auto text-sm text-muted-foreground">{summarise(findings)}</span>
        </header>

        <div className="max-h-[60vh] overflow-y-auto">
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
        </div>
      </PopoverContent>
    </Popover>
  );
}

function FindingRow({ finding, isExpanded, onShow }: FindingRowProps) {
  const rule = rules.find((candidate) => candidate.id === finding.ruleId);

  return (
    <div className="border-b border-border/60 last:border-b-0">
      <button
        type="button"
        onClick={onShow}
        className="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors outline-none hover:bg-accent/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <span
          aria-hidden
          className={cn(
            "mt-1.5 size-1.5 shrink-0 rounded-full",
            backgroundTone({ tone: severityTone(finding.severity) }),
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-foreground">{finding.title}</span>
          <span className="block text-sm leading-snug text-muted-foreground">
            {finding.message}
          </span>
        </span>
        <span className="shrink-0 text-sm whitespace-nowrap text-muted-foreground-subtle">
          {describeSubjects(finding.subjects)}
        </span>
      </button>

      {/*
        The paragraph that teaches, on request. `explain` is the field the
        schema describes as "shown when the user asks why" — printing it in the
        row would make every finding four lines tall and the ranking pointless.
      */}
      {isExpanded && (
        <div className="px-3 pb-3 pl-7">
          <p className="text-sm leading-relaxed text-muted-foreground">{finding.explain}</p>
          {/* Absent for a rule with no `fix` — most of the corpus still only
              has a sentence to offer, and that stays true rather than showing
              a button that would error. docs/MILESTONE-12.md. */}
          {rule?.fix && <FixPreview finding={finding} rule={rule} />}
        </div>
      )}
    </div>
  );
}
