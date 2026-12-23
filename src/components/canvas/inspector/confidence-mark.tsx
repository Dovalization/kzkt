"use client";

import { CONFIDENCE_KEY } from "kzkt/registry/component";

import { SOFT_FIGURE_ICON } from "@/components/ui/icons";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { capitaliseLabel } from "@/shared/lib/format";

import type { NodeInstance } from "kzkt/design/design";
import type { Cited, ComponentDefinition, Param } from "kzkt/registry/component";

/**
 * How good the registry's number is, for the figures where the answer is "not very".
 *
 * `provenance` says where a DESIGN's number came from, and this says what the REGISTRY's rests on.
 *
 * **Only the soft tiers are marked.** `rule-of-thumb` and `estimate` rest on somebody's judgement, and a
 * mark that is always there says nothing.
 *
 * Absence has to be learned, and it means "cited, and not soft" only because the schema requires every
 * stated capacity figure to cite a tier. Absence can never mean "nobody said", which is what makes the
 * sparse reading safe.
 */
const SOFT_TIER: Partial<Record<Cited["tier"], { label: string; explains: string }>> = {
  "rule-of-thumb": {
    label: "rule of thumb",
    explains: "Good for comparing designs, not for sizing one.",
  },
  estimate: {
    label: "estimate",
    explains: "A considered guess. Measure it before you rely on it.",
  },
};

/**
 * The tier describing a param's figure, when the registry's number is the one
 * in force.
 *
 * `undefined` for a param the design has set, and that is the load-bearing
 * half: the mark describes the REGISTRY's figure, so the moment a user types
 * their own it would be describing a number nobody in the registry wrote.
 * `value === undefined` is already how this panel reads "the default is in
 * force" — see `ParamField`'s own note on sparseness.
 *
 * A param may affect more than one field (`serviceTimeP50Ms` moves the p99
 * with it), so the first tier found wins; they are two quantiles of one cited
 * pair and cannot disagree.
 */
export const toSoftTier = (
  component: ComponentDefinition,
  spec: Param,
  value: number | string | boolean | undefined,
): { label: string; explains: string } | undefined => {
  if (value !== undefined) return undefined;

  const cited = component.baseline.confidence;
  if (!cited) return undefined;

  for (const field of spec.affects ?? []) {
    const key = CONFIDENCE_KEY[field];
    const tier = key === undefined ? undefined : cited[key]?.tier;
    const soft = tier === undefined ? undefined : SOFT_TIER[tier];
    if (soft) return soft;
  }

  return undefined;
};

/**
 * The same answer for a term of a Formula, which names capacity fields
 * directly (`replicaCapacityRps`) rather than through a param. A node that states a
 * setting feeding the field has replaced the registry's figure, so the tier no
 * longer describes it.
 */
export const toTermSoftTier = (
  component: ComponentDefinition,
  label: string,
  statedParams?: NodeInstance["params"],
): { label: string; explains: string } | undefined => {
  const isStated = component.params.some(
    (param) =>
      statedParams?.[param.key] !== undefined &&
      (param.affects ?? []).some((field) => CONFIDENCE_KEY[field] === label),
  );
  if (isStated) return undefined;

  const tier = component.baseline.confidence?.[label]?.tier;
  return tier === undefined ? undefined : SOFT_TIER[tier];
};

/**
 * Focusable on purpose, for the reason `ProvenanceMark` is: the tooltip is the
 * only place the sentence lives, so a trigger nobody can reach by keyboard
 * would hide it from exactly the users who cannot hover.
 */
interface ConfidenceLabelProps {
  label: string;
}

interface ConfidenceMarkProps {
  label: string;
  explains: string;
}

export function ConfidenceMark({ label, explains }: ConfidenceMarkProps) {
  const name = capitaliseLabel(label);

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={<span className="inline-flex text-muted-foreground-subtle" tabIndex={0} />}
        >
          <SOFT_FIGURE_ICON className="size-3.5" aria-hidden />
          <span className="sr-only">{label}</span>
        </TooltipTrigger>
        <TooltipContent variant="note">
          <span className="flex items-center gap-2 font-semibold text-foreground">
            <SOFT_FIGURE_ICON aria-hidden className="size-4 shrink-0" />
            {name}
          </span>
          <span>{explains}</span>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/**
 * The same answer as `ConfidenceMark`, as words, for a place that is itself a popover: a tooltip
 * would open inside it.
 */
export function ConfidenceLabel({ label }: ConfidenceLabelProps) {
  return <span className="text-xs text-muted-foreground-subtle">≈ {label}</span>;
}
