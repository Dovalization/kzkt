"use client";

import { CATEGORY_LABELS } from "kzkt/registry/component";

import { InfoHint } from "@/components/ui/info-hint";
import { Separator } from "@/components/ui/separator";
import { capitaliseLabel, formatCostUnits, formatLatency, formatRps } from "@/shared/lib/format";
import { splitFirstSentence } from "@/shared/lib/sentences";

import { ConfidenceMark, toTermSoftTier } from "./confidence-mark";
import { Reading } from "./reading";

import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * What a component IS, before there is a node to ask about.
 *
 * Every other panel here describes something in the document — a node, an edge,
 * a group. This one describes a catalogue entry, and it exists because the
 * palette needed somewhere to put a component's own words and this is already
 * that somewhere. `summary`, `caveats` and a cited `baseline` are in the
 * registry for all nineteen components and were readable in no surface at all.
 *
 * **The palette does not show them itself, and four attempts is why.** A strip
 * at the foot of the dialog took height from the nineteen rows the palette
 * exists to show; a `⌥⏎` to expand it made a user ask for something they
 * wanted by default; a column inside the dialog cost 44rem, which is a document
 * window for a control whose job is to place a node in two seconds; and a card
 * floating beside it read as a second surface with no home. The common factor
 * was a paragraph of prose next to a picker.
 *
 * The inspector already has the room, already has the user's attention when
 * they care, and already states a figure the one way `Reading` states figures.
 * The palette only says which component it is pointing at.
 *
 * **No `NodeState`, and none is possible.** Nothing has been placed, so there is
 * no offered rate, no utilisation and no queue — every number here is what the
 * REGISTRY declares per replica, which is why the section is headed for it.
 */

interface ComponentPanelProps {
  component: ComponentDefinition;
}

interface SoftTierProps {
  component: ComponentDefinition;
  field: string;
}

export function ComponentPanel({ component }: ComponentPanelProps) {
  const { baseline: capacity } = component;
  const productList = component.products === undefined ? undefined : component.products.join(", ");
  const summaryFirstSentence = splitFirstSentence(component.summary).first;

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-1 p-4">
        <h2 className="flex items-center gap-1.5 text-base">
          {component.title}
          <InfoHint subject={component.title} text={component.summary} />
        </h2>
        <p className="text-sm text-muted-foreground">{CATEGORY_LABELS[component.category]}</p>
        {productList !== undefined && (
          <p className="text-sm text-muted-foreground-subtle">Stands for {productList}</p>
        )}
      </header>

      <Separator />
      <section className="p-4">
        <p className="text-sm leading-relaxed text-muted-foreground">{summaryFirstSentence}</p>
      </section>

      {/* The "does NOT" list, which is the highest-value field per word in the
          whole registry — and the reason this panel is worth opening before a
          node exists rather than after. `text-warning` because a caveat is
          about something going wrong, which is what that colour means
          everywhere else on this board. */}
      {component.caveats && component.caveats.length > 0 && (
        <>
          <Separator />
          <section className="flex flex-col gap-2 p-4">
            {component.caveats.map((caveat) => (
              <p key={caveat} className="flex gap-1.5 text-sm leading-snug text-warning">
                <span aria-hidden>✕</span>
                <span className="min-w-0">{caveat}</span>
              </p>
            ))}
          </section>
        </>
      )}

      <Separator />
      <section className="flex flex-col gap-1 p-4">
        <h3 className="pb-1 text-sm text-muted-foreground">Per replica, as declared</h3>

        {capacity.replicaCapacityRps !== undefined && (
          <Reading
            label={capitaliseLabel("capacity")}
            value={`${formatRps(capacity.replicaCapacityRps)} rps`}
            mark={<SoftTier component={component} field="replicaCapacityRps" />}
          />
        )}
        {capacity.serviceTimeMs && (
          <>
            <Reading
              label={capitaliseLabel("p50")}
              value={formatLatency(capacity.serviceTimeMs.p50)}
              mark={<SoftTier component={component} field="serviceTimeMs" />}
            />
            <Reading
              label={capitaliseLabel("p99")}
              value={formatLatency(capacity.serviceTimeMs.p99)}
            />
          </>
        )}
        {capacity.costUnits !== undefined && (
          <Reading
            label={capitaliseLabel("cost")}
            value={`${formatCostUnits(capacity.costUnits)} units`}
            mark={<SoftTier component={component} field="costUnits" />}
          />
        )}
      </section>
    </div>
  );
}

/**
 * The mark, where the registry's figure rests on somebody's judgement.
 *
 * `null` for the tiers that cite something outside this project, which is what
 * makes the sparse reading safe — see `confidence-mark.tsx` for why marking all
 * four tiers would say nothing.
 */
function SoftTier({ component, field }: SoftTierProps) {
  const tier = toTermSoftTier(component, field);
  return tier ? <ConfidenceMark {...tier} /> : null;
}
