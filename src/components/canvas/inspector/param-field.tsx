"use client";

import { useId, useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { InfoHint } from "@/components/ui/info-hint";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { splitFirstSentence } from "@/shared/lib/sentences";

import { useTextBuffer } from "../use-text-buffer";
import { ConfidenceMark } from "./confidence-mark";
import { FieldSelect } from "./field-select";
import { FigureSourceMenu, toFigureSource } from "./figure-source";

import type { ChosenSource } from "./figure-source";
import type { ProvenanceSource } from "kzkt/primitives";
import type { Param } from "kzkt/registry/component";
import type { ReactNode } from "react";

type ParamValue = number | string | boolean;

interface ParamFieldProps {
  spec: Param;
  /** Absent means the registry default is in force — sparseness made visible. */
  value: ParamValue | undefined;
  provenance: ProvenanceSource | undefined;
  /**
   * How good the REGISTRY's number is, when the registry's number is the one in
   * force. Resolved by the caller, which has the component.
   */
  confidence: { label: string; explains: string } | undefined;
  onChange: (value: ParamValue) => void;
  /** A user emptied the field, so the default is in force again. */
  onClear: () => void;
  onSourceChange: (source: ChosenSource) => void;
}

interface FieldProps<Spec extends Param> {
  spec: Spec;
  value: ParamValue | undefined;
  id: string;
  onChange: (value: ParamValue) => void;
  onClear: () => void;
}

const defaultText = (spec: Exclude<Param, { kind: "text" }>): string => {
  if (spec.kind === "number")
    return `${String(toShown(spec, spec.default))}${spec.unit === "share" ? "%" : ""}`;
  if (spec.kind === "boolean") return spec.default ? "on" : "off";
  return spec.options.find((option) => option.value === spec.default)?.label ?? spec.default;
};

export function ParamField({
  spec,
  value,
  provenance,
  confidence,
  onChange,
  onClear,
  onSourceChange,
}: ParamFieldProps) {
  const fieldId = useId();
  const helpFirstSentence = splitFirstSentence(spec.help ?? "").first;

  // The union is narrowed by `kind`, but the lookup table cannot prove to the
  // compiler that it picked the matching renderer, so this is asserted once
  // here rather than repeated as a cast in each arm above.
  const Field = FIELDS[spec.kind] as (props: FieldProps<Param>) => ReactNode;

  // Beside the label rather than inside the field: `type="number"` draws native
  // spinners at its right edge, and a suffix positioned there collides with
  // them at a width that differs per browser.
  const unit = spec.kind === "number" && spec.unit ? UNIT_SUFFIX[spec.unit] : undefined;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2 text-sm text-muted-foreground">
        <span className="flex items-baseline gap-2">
          <label htmlFor={fieldId}>{spec.label}</label>
          {spec.help && <InfoHint subject={spec.label} text={spec.help} />}
          {/* Free text never reaches the solver, so it is not a figure. */}
          {spec.kind !== "text" && (
            <FigureSourceMenu
              figure={spec.label}
              source={toFigureSource(value, provenance)}
              // `Stated` has no meaning for a figure that the design does not state.
              offered={
                value === undefined ? ["measured", "default"] : ["measured", "stated", "default"]
              }
              defaultText={defaultText(spec)}
              onChoose={onSourceChange}
            />
          )}
          {confidence && <ConfidenceMark {...confidence} />}
        </span>
        {unit && <span className="font-mono text-muted-foreground-subtle">{unit}</span>}
      </div>
      <Field spec={spec} value={value} id={fieldId} onChange={onChange} onClear={onClear} />
      {spec.help && (
        <span className="text-xs text-muted-foreground-subtle">{helpFirstSentence}</span>
      )}
    </div>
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
  rps: "rps",
  ms: "ms",
  bytes: "B",
  percent: "%",
  share: "%",
  "usd-per-month": "$/mo",
};

/** A share is stored from 0 to 1 and typed as a percent. 12 digits drop the float noise of ×100 and ÷100. */
const PERCENT_PER_SHARE = 100;

const toShown = (spec: NumberParam, stored: number): number =>
  spec.unit === "share" ? Number((stored * PERCENT_PER_SHARE).toPrecision(12)) : stored;

const toStored = (spec: NumberParam, shown: number): number =>
  spec.unit === "share" ? Number((shown / PERCENT_PER_SHARE).toPrecision(12)) : shown;

/**
 * One parameter, rendered by its `kind`.
 *
 * `Param` is a discriminated union precisely so this is a lookup rather
 * than a ladder of `if (spec.min !== undefined)` guesses at what a spec meant.
 * Adding a kind to the schema makes this file fail to compile, which is the
 * point of it being a union at all.
 */
const FIELDS: {
  [Kind in Param["kind"]]: (props: FieldProps<Extract<Param, { kind: Kind }>>) => ReactNode;
} = {
  number: NumberField,

  // A select trigger is not labelable, so it takes the name and not the `id`.
  enum: ({ spec, value, onChange }) => (
    <FieldSelect
      value={typeof value === "string" ? value : spec.default}
      options={spec.options}
      onValueChange={onChange}
      ariaLabel={spec.label}
    />
  ),

  boolean: ({ spec, value, id, onChange }) => (
    <Checkbox
      id={id}
      checked={typeof value === "boolean" ? value : spec.default}
      onCheckedChange={onChange}
    />
  ),

  text: ({ spec, value, id, onChange }) => (
    <Textarea
      id={id}
      rows={spec.multiline ? 3 : 1}
      placeholder={spec.placeholder ?? ""}
      value={typeof value === "string" ? value : ""}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  ),
};

function NumberField({ spec, value, id, onChange, onClear }: FieldProps<NumberParam>) {
  const resolved = toShown(spec, typeof value === "number" ? value : spec.default);
  // An emptied field returns the figure to its default at once. The buffer
  // must not show that default while the user still types, or the next digit
  // lands after it.
  const [isEmptied, setIsEmptied] = useState(false);
  const { text, setText } = useTextBuffer(isEmptied ? "" : String(resolved));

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
    setIsEmptied(raw === "");

    if (raw === "") {
      onClear();
      return;
    }

    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;

    onChange(Math.min(Math.max(toStored(spec, parsed), spec.min), spec.max));
  };

  const handleBlur = (): void => {
    setIsEmptied(false);
    setText(String(resolved));
  };

  const shownMin = toShown(spec, spec.min);
  const shownMax = toShown(spec, spec.max);
  const shownStep = toShown(spec, spec.step ?? 1);

  return (
    <Input
      id={id}
      type="number"
      className="font-mono"
      min={shownMin}
      max={shownMax}
      step={shownStep}
      value={text}
      onChange={(event) => {
        handleChange(event.target.value);
      }}
      onBlur={handleBlur}
    />
  );
}
