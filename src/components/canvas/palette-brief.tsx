"use client";

import { ConfidenceMark, toTermSoftTier } from "@/components/canvas/inspector/confidence-mark";
import { useCommandState } from "@/components/ui/command";
import { formatCostUnits, formatLatency, formatRps } from "@/shared/lib/format";

import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * What the highlighted component says about itself, at the foot of the palette.
 *
 * The registry has carried `summary`, `caveats` and a cited `capacity` for all
 * nineteen components since they were written, and until this it was readable
 * in no surface at all — you chose a component by its name and found out what it
 * does by placing it and reading the inspector.
 *
 * **A column, always, and nothing to press.** It was a strip at the foot of the
 * dialog first, two lines standing and the rest behind ⌥⏎, and that shape lost
 * on both counts it was chosen for: the strip took height from the list it sits
 * under, and a toggle makes a reader ask for something they wanted by default.
 * Beside the list it costs the list nothing, and there is no state to be in.
 *
 * The dialog is wider for it, which is the trade taken knowingly — reading is
 * what the pane is for, and a component you are about to place is one you should
 * be able to read about without asking.
 *
 * `aria-live="polite"` and OUTSIDE the listbox, so a screen reader hears the
 * caveat as the highlight moves without the row's own name being rewritten
 * under it.
 */

interface PaletteBriefProps {
  /** Every component, keyed by the `value` its row gives `cmdk`. */
  byValue: ReadonlyMap<string, ComponentDefinition>;
}

export function PaletteBrief({ byValue }: PaletteBriefProps) {
  // `cmdk` owns which row is highlighted, and a second copy of an answer it
  // already has is a copy that can disagree with it.
  const value = useCommandState((state) => state.value);
  const component = value === undefined ? undefined : byValue.get(value);

  const throughput = component && toTermSoftTier(component, "rpsPerReplica");

  return (
    /*
     * The column keeps its width with nothing in it. A pane that collapsed when
     * a search matched nothing would resize the dialog under the reader's
     * cursor, which is the thing the fixed height already exists to stop.
     *
     * `aria-live="polite"` and outside the listbox, so what is here is announced
     * as the highlight moves without the row's own name being rewritten.
     */
    <div
      aria-live="polite"
      className="hidden w-72 shrink-0 flex-col border-l border-border md:flex"
    >
      {component && (
        <>
          {/*
            The prose scrolls; the figures below it do not. A component with four
            caveats would otherwise push its own numbers out of the pane, and
            they are the half a reader came to compare.

            `tabIndex` because it scrolls and holds nothing focusable, which axe
            refuses (`scrollable-region-focusable`) and refuses correctly: a
            region somebody can only reach with a wheel is a region a keyboard
            cannot read. `role="group"` is what lets it carry the name — a
            focusable `div` with no role is an anonymous stop in the tab order.
          */}
          <div
            role="group"
            aria-label={component.name}
            tabIndex={0}
            className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3 outline-none focus-ring focus-visible:ring-inset"
          >
            <p className="text-sm leading-relaxed text-muted-foreground">{component.summary}</p>

            {/* The "does NOT" list, which is the highest-value field per word in
                the whole registry, in the one colour that says something is
                about to go wrong. */}
            {component.caveats && component.caveats.length > 0 && (
              <ul className="flex flex-col gap-1.5">
                {component.caveats.map((caveat) => (
                  <li key={caveat} className="flex gap-1.5 text-sm leading-snug text-warning">
                    <span aria-hidden>✕</span>
                    <span className="min-w-0">{caveat}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-t border-border px-4 py-2 font-mono text-sm text-muted-foreground tabular-nums">
            {component.capacity.rpsPerReplica !== undefined && (
              <span className="flex items-center gap-1">
                {formatRps(component.capacity.rpsPerReplica)}/replica
                {throughput && <ConfidenceMark {...throughput} />}
              </span>
            )}
            {component.capacity.serviceTimeMs && (
              <>
                <span>{formatLatency(component.capacity.serviceTimeMs.p50)} p50</span>
                <span>{formatLatency(component.capacity.serviceTimeMs.p99)} p99</span>
              </>
            )}
            {/* "cost" spelled out, because a bare 0.6 beside two latencies reads
                as a third duration. `slo.ts` is still the only place a currency
                is allowed to appear; this is the weight, not a bill. */}
            {component.capacity.costUnits !== undefined && (
              <span>{formatCostUnits(component.capacity.costUnits)} cost</span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
