"use client";

import { ConfidenceMark, toTermSoftTier } from "@/components/canvas/inspector/confidence-mark";
import { useCommandState } from "@/components/ui/command";
import { formatCostUnits, formatLatency, formatRps } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * What the highlighted component says about itself, at the foot of the palette.
 *
 * The registry has carried `summary`, `caveats` and a cited `capacity` for all
 * nineteen components since they were written, and until this it was readable
 * in no surface at all — you chose a component by its name and found out what it
 * does by placing it and reading the inspector.
 *
 * **Two lines standing, the whole entry on ⌥⏎.** The standing pair is the
 * sharpest caveat and the figures, because the caveat is the field that changes
 * a decision — "does NOT make the consumer faster" is worth more per word than
 * the paragraph above it. Everything else is one keystroke away and stays open
 * once asked for, so somebody comparing three stores asks once rather than once
 * per store.
 *
 * **It grows in place.** A second column beside the list was the first shape and
 * a panel sliding out of an edge is a second surface saying a related thing; the
 * strip that is already on screen getting taller is one surface with two heights.
 * The dialog keeps its width either way — only the split between the list and
 * this moves, so nothing the reader was looking at jumps.
 *
 * `aria-live="polite"` and OUTSIDE the listbox, so a screen reader hears the
 * caveat as the highlight moves without the row's own name being rewritten
 * under it.
 */

interface PaletteBriefProps {
  /** Every component, keyed by the `value` its row gives `cmdk`. */
  byValue: ReadonlyMap<string, ComponentDefinition>;
  isExpanded: boolean;
}

/**
 * The first sentence, for a component that states no caveat.
 *
 * Better than an empty band, and better than the whole summary: the standing
 * line is one line high, and a paragraph clipped by its container is a sentence
 * that stops mid-word.
 */
const firstSentence = (summary: string): string => {
  const end = summary.indexOf(". ");
  return end === -1 ? summary : summary.slice(0, end + 1);
};

export function PaletteBrief({ byValue, isExpanded }: PaletteBriefProps) {
  // `cmdk` owns which row is highlighted, and a second copy of an answer it
  // already has is a copy that can disagree with it.
  const value = useCommandState((state) => state.value);
  const component = value === undefined ? undefined : byValue.get(value);

  // Nothing highlighted is a real state — an empty search, or a scope with
  // nothing in it — and a bar with no subject is a bar that should not be there.
  if (!component) return null;

  const { capacity, caveats = [] } = component;
  const standing = caveats[0] ?? firstSentence(component.summary);
  const shown = isExpanded ? caveats : caveats.slice(0, 1);
  const throughput = toTermSoftTier(component, "rpsPerReplica");

  return (
    <div
      aria-live="polite"
      /*
       * `max-h` and its own scroll, so the DIALOG never resizes. Expanding is a
       * change to the split between the list and this, not to the box they are
       * both in — a panel that grows past the reader's cursor has moved the
       * thing they were about to click.
       */
      className="-mx-1 flex max-h-56 shrink-0 flex-col gap-1.5 overflow-y-auto border-t border-border bg-background/40 px-4 py-2"
    >
      {isExpanded && (
        <p className="text-sm leading-relaxed text-muted-foreground">{component.summary}</p>
      )}

      {/* The caveats, or the summary's opening line for a component that states
          none. `text-warning` because a "does NOT" is the one line here that is
          about something going wrong. */}
      {shown.length === 0 ? (
        <p className="text-sm leading-snug text-muted-foreground">{standing}</p>
      ) : (
        <ul className={cn("flex flex-col gap-1", !isExpanded && "leading-snug")}>
          {shown.map((caveat) => (
            <li key={caveat} className="flex gap-1.5 text-sm leading-snug text-warning">
              <span aria-hidden>✕</span>
              <span className="min-w-0">{caveat}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-sm text-muted-foreground tabular-nums">
        {capacity.rpsPerReplica !== undefined && (
          <span className="flex items-center gap-1">
            {formatRps(capacity.rpsPerReplica)}/replica
            {throughput && <ConfidenceMark {...throughput} />}
          </span>
        )}
        {capacity.serviceTimeMs && <span>{formatLatency(capacity.serviceTimeMs.p50)} p50</span>}
        {isExpanded && capacity.serviceTimeMs && (
          <span>{formatLatency(capacity.serviceTimeMs.p99)} p99</span>
        )}
        {/* "cost units" spelled out, because `0.6` beside two latencies reads
            as a third duration otherwise. `slo.ts` is still the only place a
            currency is allowed to appear; this is the weight, not a bill. */}
        {capacity.costUnits !== undefined && (
          <span>{formatCostUnits(capacity.costUnits)} cost</span>
        )}
      </div>
    </div>
  );
}
