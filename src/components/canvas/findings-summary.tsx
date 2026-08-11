"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/shared/utils/cn";

import { useFindings } from "./findings-provider";
import { FixPreview } from "./fix-preview";
import { useInteractionStore } from "./interaction-provider";
import { useRegistry } from "./registry-provider";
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

const SEVERITY_DOT: Record<Severity, string> = {
  error: "bg-destructive",
  warn: "bg-warning",
  info: "bg-muted-foreground",
};

/**
 * Re-asserted per severity, `!important` and all, because the ghost variant's
 * own hover is not merely unwanted here — it OUTRANKS a plain override.
 * `dark:hover:bg-muted/50` is two variants stacked, `hover:bg-warning` is
 * one, and Tailwind's cascade favours the more specific selector regardless
 * of which one appears later in the file — measured, not assumed: the
 * un-`!`'d version rendered grey-on-hover, matching `dark:hover:bg-muted/50`
 * exactly. Ghost's `hover:text-foreground` needed the same treatment for the
 * same reason — a light glyph on the disc was the other half of the grey read.
 *
 * Brightness itself is NOT a Tailwind class here, unlike an earlier version
 * of this file — measured, and both `hover:brightness-100` and
 * `hover:opacity-100` compiled to classes present in the DOM that produced no
 * visible effect on this element; `getComputedStyle` confirmed it directly,
 * and nothing about the `bg`/`text` overrides above explains why THOSE apply
 * and these did not — those needed `!important` to beat a real competing
 * class from the ghost variant, and neither `brightness` nor `opacity` has
 * one. Rather than ship a hover state that measurably does not work, the
 * brightening is inline style driven by real pointer/open state below — see
 * `EMPHASIS_FILTER`.
 */
const SEVERITY_BADGE: Record<Severity, string> = {
  error:
    "bg-destructive text-destructive-foreground hover:!bg-destructive aria-expanded:!bg-destructive hover:!text-destructive-foreground aria-expanded:!text-destructive-foreground",
  warn: "bg-warning text-warning-foreground hover:!bg-warning aria-expanded:!bg-warning hover:!text-warning-foreground aria-expanded:!text-warning-foreground",
  info: "bg-muted-foreground text-background hover:!bg-muted-foreground aria-expanded:!bg-muted-foreground hover:!text-background aria-expanded:!text-background",
};

/**
 * Brighter at rest, settling to the plain severity colour on hover or while
 * open — the disc is meant to catch the eye before you have looked at it,
 * and to stop insisting once you have. Inline rather than a Tailwind
 * variant: this is the second property (after `bg`/`text`) where a `hover:`
 * utility measurably did nothing on this element, so this one skips straight
 * to the mechanism that cannot fail to apply — the browser has no cascade
 * to lose against an inline `style`.
 */
const EMPHASIS_FILTER = { rest: "brightness(1.2)", settled: "brightness(1)" };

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
  const [isHovered, setIsHovered] = useState(false);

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
            variant="ghost"
            size="icon-xs"
            aria-label={`${plural(findings.length, "finding", "findings")} — click to view`}
            className={cn("rounded-full transition-[filter] duration-150", SEVERITY_BADGE[worst])}
            style={{
              filter: isOpen || isHovered ? EMPHASIS_FILTER.settled : EMPHASIS_FILTER.rest,
            }}
            onMouseEnter={() => {
              setIsHovered(true);
            }}
            onMouseLeave={() => {
              setIsHovered(false);
            }}
          />
        }
      >
        <StatusIcon severity={worst} aria-hidden className="size-3" />
      </PopoverTrigger>

      <PopoverContent
        side="bottom"
        align="end"
        sideOffset={8}
        className="w-96 max-w-none flex-col gap-0 p-0"
      >
        <header className="flex items-center gap-2 border-b border-border px-4 py-2.5">
          <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", SEVERITY_DOT[worst])} />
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
  const { rules } = useRegistry();
  const rule = rules.find((candidate) => candidate.id === finding.ruleId);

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
        <div className="px-4 pb-3 pl-8">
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
