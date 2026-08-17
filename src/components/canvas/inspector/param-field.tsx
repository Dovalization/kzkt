"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

import { useTextBuffer } from "../use-text-buffer";
import { FieldSelect } from "./field-select";

import type { ParamSpec } from "@/registry/component";
import type { ReactNode } from "react";

type ParamValue = number | string | boolean;

interface ParamFieldProps {
  spec: ParamSpec;
  /** Absent means the registry default is in force — sparseness made visible. */
  value: ParamValue | undefined;
  onChange: (value: ParamValue) => void;
}

type NumberSpec = Extract<ParamSpec, { kind: "number" }>;

/**
 * `ParamSpec.unit` was declared and rendered nowhere, which made it a field a
 * contributor could set with no way to tell it did nothing.
 *
 * Exhaustive over the schema's own union, so adding a unit fails to compile
 * here rather than rendering `undefined` — `count` is excluded by the schema
 * itself, for the reason recorded there.
 */
const UNIT_SUFFIX: Record<NonNullable<NumberSpec["unit"]>, string> = {
  rps: "req/s",
  ms: "ms",
  bytes: "B",
  percent: "%",
  usd_month: "$/mo",
};

/**
 * One parameter, rendered by its `kind`.
 *
 * `ParamSpec` is a discriminated union precisely so this is a lookup rather
 * than a ladder of `if (spec.min !== undefined)` guesses at what a spec meant.
 * Adding a kind to the schema makes this file fail to compile, which is the
 * point of it being a union at all.
 */
const FIELDS: {
  [Kind in ParamSpec["kind"]]: (props: {
    spec: Extract<ParamSpec, { kind: Kind }>;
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
    <textarea
      className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      rows={spec.multiline ? 3 : 1}
      placeholder={spec.placeholder ?? ""}
      value={typeof value === "string" ? value : ""}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  ),
};

export function ParamField({ spec, value, onChange }: ParamFieldProps) {
  // The union is narrowed by `kind`, but the lookup table cannot prove to the
  // compiler that it picked the matching renderer, so this is asserted once
  // here rather than repeated as a cast in each arm above.
  const Field = FIELDS[spec.kind] as (props: {
    spec: ParamSpec;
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
        {spec.label}
        {unit && <span className="font-mono text-muted-foreground-subtle">{unit}</span>}
      </span>
      <Field spec={spec} value={value} onChange={onChange} />
      {spec.help && <span className="text-sm text-muted-foreground-subtle">{spec.help}</span>}
    </label>
  );
}

function NumberField({
  spec,
  value,
  onChange,
}: {
  spec: NumberSpec;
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
