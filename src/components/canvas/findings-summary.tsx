"use client";

import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BACKGROUND_TONE, SEVERITY_COLOUR } from "@/shared/lib/colours";
import { plural } from "@/shared/lib/format";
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

/** Severity order, and the plural. Highest first — the summary reads that way. */
const SEVERITY_NAMES: [Severity, string, string][] = [
  ["error", "error", "errors"],
  ["warn", "warning", "warnings"],
  ["info", "note", "notes"],
];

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
  /** Opens the explanation and selects the finding's subjects. */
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
  const worstTone = BACKGROUND_TONE[SEVERITY_COLOUR[worst]];

  /*
   * One press, and it does mean two things: it opens the finding's explanation
   * and it puts the finding's subjects under the inspector.
   *
   * That is one intent rather than two — "show me this finding" — and the thing
   * actually missing was that nothing SAID the row opens. The chevron says it
   * now, as an indicator rather than a second control: split into its own
   * button it took width from the title, which then wrapped a line earlier, and
   * lit a full-height hover block beside a row that is two lines tall.
   */
  const show = (finding: Finding) => {
    setExpandedRuleId(expandedRuleId === finding.ruleId ? undefined : finding.ruleId);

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
      {/*
        Not a `Button`. The disc is a severity indicator that happens to open a
        panel, and every button variant brings a hover background a severity
        colour then has to outrank — `ghost`'s is `dark:hover:bg-muted/50`, two
        stacked variants, which is what four `!important`s and an inline
        `style` used to be fighting. Nothing competes here, so the emphasis is
        two ordinary classes: brighter at rest to catch the eye, settling once
        you have looked at it.
      */}
      <PopoverTrigger
        aria-label={`${plural(findings.length, "finding", "findings")} — click to view`}
        className={cn(
          "inline-flex size-6 shrink-0 items-center justify-center rounded-full text-background brightness-110 transition-[filter] duration-150 outline-none hover:brightness-100 focus-ring aria-expanded:brightness-100",
          worstTone,
        )}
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
          <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", worstTone)} />
          <span className="text-sm text-foreground">
            {plural(findings.length, "finding", "findings")}
          </span>
          {/* The breakdown by severity, which the count alone cannot give: three
              warnings and three errors are the same number and not the same day. */}
          <span className="ml-auto text-2xs tracking-wide text-muted-foreground-subtle uppercase">
            {summarise(findings)}
          </span>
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
  const tone = BACKGROUND_TONE[SEVERITY_COLOUR[finding.severity]];

  return (
    <div className="border-b border-border/60 last:border-b-0">
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={onShow}
        className="focus-ring flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-accent/40 focus-visible:ring-inset"
      >
        <span aria-hidden className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", tone)} />
        <span className="min-w-0 flex-1">
          {/* The title has the line to itself — it is what the row is FOR, and
              anything sharing that line was either truncating it or reserving
              width from every line beneath it. */}
          <span className="block text-sm text-foreground">{finding.title}</span>

          <span className="flex items-start gap-2">
            {/* The message is the teaser: one line at rest, whole when opened. */}
            <span
              className={cn(
                "min-w-0 flex-1 text-sm leading-snug text-muted-foreground",
                !isExpanded && "line-clamp-1",
              )}
            >
              {finding.message}
            </span>
            {/* Scope, as a chip rather than a phrase. Beside the teaser rather
                than the title, where the truncation already leaves slack, so it
                costs no width anything else wanted. */}
            <Badge variant="outline" className="shrink-0">
              {describeSubjects(finding.subjects)}
            </Badge>
          </span>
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
