"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { PROVENANCE_ICON } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { useTextBuffer } from "../use-text-buffer";
import { ConfidenceMark } from "./confidence-mark";
import { FieldSelect } from "./field-select";

import type { ProvenanceSource } from "@/components/ui/icons";
import type { Param } from "kzkt/registry/component";
import type { ReactNode } from "react";

type ParamValue = number | string | boolean;

interface ParamFieldProps {
  spec: Param;
  /** Absent means the registry default is in force — sparseness made visible. */
  value: ParamValue | undefined;
  /**
   * Where this number came from, when the design says.
   *
   * The whole of `ROADMAP.md`'s sizing claim rests on the difference: on
   * registry defaults the tool reasons, and on measured figures it sizes. That
   * makes the claim per-FIGURE rather than a mode — a design whose store was
   * measured and whose app server was guessed can size the store — and a
   * per-figure claim only means something if a user can see which is which.
   */
  provenance: ProvenanceSource | undefined;
  /**
   * How good the REGISTRY's number is, when the registry's number is the one in
   * force. Resolved by the caller, which has the component; `toSoftTier` is
   * where the "in force" half is decided, and it is why this and `provenance`
   * are never both set — one describes a figure the design supplied and the
   * other a figure it did not.
   */
  confidence: { label: string; explains: string } | undefined;
  onChange: (value: ParamValue) => void;
}

/**
 * What each source is worth saying, in the fewest words that stay honest.
 *
 * `derived` is not a weaker `measured` — it is the tool having back-computed a
 * number from something observed, so the observation is real and the arithmetic
 * on top of it is ours. Naming them the same would be the overclaim the schema's
 * enum exists to prevent, so the two sentences say different things rather than
 * one hedging the other.
 *
 * The short word is the accessible name and the line is the tooltip: a screen
 * reader gets "measured" where a pointer gets what it contrasts with, and
 * neither has to guess at an unlabelled mark. One line each, because a tooltip
 * on a mark beside a label is read in passing — the argument for the
 * distinction belongs in `ROADMAP.md`, not in a hover.
 */
const PROVENANCE_NOTE: Record<ProvenanceSource, { label: string; explains: string }> = {
  measured: { label: "measured", explains: "From your own system, not the registry." },
  derived: { label: "derived", explains: "Back-computed from something measured." },
  assumed: { label: "assumed", explains: "The import chose this. Its input did not say." },
};

export function ParamField({ spec, value, provenance, confidence, onChange }: ParamFieldProps) {
  // The union is narrowed by `kind`, but the lookup table cannot prove to the
  // compiler that it picked the matching renderer, so this is asserted once
  // here rather than repeated as a cast in each arm above.
  const Field = FIELDS[spec.kind] as (props: {
    spec: Param;
    value: ParamValue | undefined;
    onChange: (value: ParamValue) => void;
  }) => ReactNode;

  // Beside the label rather than inside the field: `type="number"` draws native
  // spinners at its right edge, and a suffix positioned there collides with
  // them at a width that differs per browser.
  const unit = spec.kind === "number" && spec.unit ? UNIT_SUFFIX[spec.unit] : undefined;

  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-baseline justify-between gap-2 text-sm text-muted-foreground">
        <span className="flex items-baseline gap-2">
          {spec.label}
          {provenance && <ProvenanceMark source={provenance} />}
          {confidence && <ConfidenceMark {...confidence} />}
        </span>
        {unit && <span className="font-mono text-muted-foreground-subtle">{unit}</span>}
      </span>
      <Field spec={spec} value={value} onChange={onChange} />
      {spec.help && <span className="text-sm text-muted-foreground-subtle">{spec.help}</span>}
    </label>
  );
}

/**
 * The mark that says where this field's number came from.
 *
 * Focusable on purpose. A tooltip is the only place the sentence lives, so a
 * trigger nobody can reach with a keyboard would hide it from exactly the
 * users who cannot hover — and `tabIndex` is what makes an inert span
 * reachable.
 */
function ProvenanceMark({ source }: { source: ProvenanceSource }) {
  const { label, explains } = PROVENANCE_NOTE[source];
  const Icon = PROVENANCE_ICON[source];

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={<span className="inline-flex text-muted-foreground" tabIndex={0} />}
        >
          {/* 14px, not 12: a ruler's tick marks turn to a smudge at `size-3`. */}
          <Icon className="size-3.5" aria-hidden />
          <span className="sr-only">{label}</span>
        </TooltipTrigger>
        <TooltipContent>{explains}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

type NumberParam = Extract<Param, { kind: "number" }>;

/**
 * `Param.unit` was declared and rendered nowhere, which made it a field a
 * contributor could set with no way to tell it did nothing.
 *
 * Exhaustive over the schema's own union, so adding a unit fails to compile
 * here rather than rendering `undefined` — `count` is excluded by the schema
 * itself, for the reason recorded there.
 */
const UNIT_SUFFIX: Record<NonNullable<NumberParam["unit"]>, string> = {
  rps: "req/s",
  ms: "ms",
  bytes: "B",
  percent: "%",
  usd_month: "$/mo",
};

/**
 * One parameter, rendered by its `kind`.
 *
 * `Param` is a discriminated union precisely so this is a lookup rather
 * than a ladder of `if (spec.min !== undefined)` guesses at what a spec meant.
 * Adding a kind to the schema makes this file fail to compile, which is the
 * point of it being a union at all.
 */
const FIELDS: {
  [Kind in Param["kind"]]: (props: {
    spec: Extract<Param, { kind: Kind }>;
    value: ParamValue | undefined;
    onChange: (value: ParamValue) => void;
  }) => ReactNode;
} = {
  number: NumberField,

  enum: ({ spec, value, onChange }) => (
    <FieldSelect
      value={typeof value === "string" ? value : spec.default}
      options={spec.options}
      onValueChange={onChange}
    />
  ),

  boolean: ({ spec, value, onChange }) => (
    <Checkbox
      checked={typeof value === "boolean" ? value : spec.default}
      onCheckedChange={onChange}
    />
  ),

  text: ({ spec, value, onChange }) => (
    <Textarea
      rows={spec.multiline ? 3 : 1}
      placeholder={spec.placeholder ?? ""}
      value={typeof value === "string" ? value : ""}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  ),
};

function NumberField({
  spec,
  value,
  onChange,
}: {
  spec: NumberParam;
  value: ParamValue | undefined;
  onChange: (value: ParamValue) => void;
}) {
  const resolved = typeof value === "number" ? value : spec.default;
  const { text, setText } = useTextBuffer(String(resolved));

  /**
   * `min`/`max` are also passed to the input below, but an HTML attribute only
   * styles validity and bounds the steppers — it does not stop a typed value,
   * so the clamp has to happen here or an out-of-range number reaches the
   * design. Clamping to the spec rather than to `SOLVER_FIELD_DOMAIN` is the
   * tighter of the two, and the registry check now guarantees the spec's range
   * sits inside its field's domain.
   *
   * `Number.isFinite` rather than `!Number.isNaN`: a numeric input accepts
   * exponent notation, so `1e999` parses to `Infinity` and sails past a NaN
   * guard. Downstream it throws twice over — `canonicalDesignForm` refuses a
   * non-finite number, and `z.number()` rejects one — so the solve cache and
   * then `saveDesign` both fail, the second silently, since autosave has
   * nowhere to report to. The design stops persisting with nothing shown.
   */
  const handleChange = (raw: string): void => {
    setText(raw);
    if (raw === "") return;

    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;

    onChange(Math.min(Math.max(parsed, spec.min), spec.max));
  };

  return (
    <Input
      type="number"
      className="font-mono"
      min={spec.min}
      max={spec.max}
      step={spec.step ?? 1}
      value={text}
      onChange={(event) => {
        handleChange(event.target.value);
      }}
    />
  );
}
