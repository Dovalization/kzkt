"use client";

import { useId, useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { PROVENANCE_ICON, SOFT_FIGURE_ICON } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { capitaliseLabel } from "@/shared/lib/format";

import { useTextBuffer } from "../use-text-buffer";
import { FieldSelect } from "./field-select";
import { isFromOutside, toFigureSource } from "./figure-source";
import { LinePart, SettingLine, useLineDescription } from "./setting-line";

import type { ChosenSource } from "./figure-source";
import type { LineAbout } from "./setting-line";
import type { ProvenanceSource } from "kzkt/primitives";
import type { Param } from "kzkt/registry/component";
import type { ReactNode } from "react";

export type ParamValue = number | string | boolean;

/** One figure of a component, with what it rests on. */
export interface ParamFigure {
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

interface ParamLineProps {
  figure: ParamFigure;
}

interface ParamPairLineProps {
  /** The p50 and the p99 of one time, in that order. */
  figures: readonly [ParamFigure, ParamFigure];
}

interface PairFieldProps {
  figure: ParamFigure;
}

interface FieldProps<Spec extends Param> {
  spec: Spec;
  value: ParamValue | undefined;
  id: string;
  onChange: (value: ParamValue) => void;
  onClear: () => void;
  /** Where the unit sits, a word in its place, as "p50" in a pair. */
  unit?: string | undefined;
  mark?: ReactNode;
  ariaLabel?: string | undefined;
}

const defaultText = (spec: Exclude<Param, { kind: "text" }>): string => {
  if (spec.kind === "number")
    return `${String(toShown(spec, spec.default))}${spec.unit === "share" ? "%" : ""}`;
  if (spec.kind === "boolean") return spec.default ? "on" : "off";
  return spec.options.find((option) => option.value === spec.default)?.label ?? spec.default;
};

const PAIR_SUFFIX = / \((p50|p99)\)$/;

/** "Service time (p50)" is "Service time" in a pair line, and its field says "p50". */
const toPairName = (label: string): string => label.replace(PAIR_SUFFIX, "");

const toAbout = (figure: ParamFigure, name: string): LineAbout => {
  const { spec, value, provenance, confidence, onSourceChange } = figure;
  return {
    name,
    help: spec.help,
    note: confidence && `${capitaliseLabel(confidence.label)}. ${confidence.explains}`,
    ...(spec.kind !== "text" && {
      source: {
        source: toFigureSource(value, provenance),
        // `Stated` has no meaning for a figure that the design does not state.
        offered: value === undefined ? ["measured", "default"] : ["measured", "stated", "default"],
        defaultText: defaultText(spec),
        onChoose: onSourceChange,
      },
    }),
  };
};

/** What a field shows before its unit: where an imported figure came from, or a soft default. */
const toFieldMark = (figure: ParamFigure): ReactNode => {
  const source = toFigureSource(figure.value, figure.provenance);
  if (isFromOutside(source)) {
    const ProvenanceIcon = PROVENANCE_ICON[source];
    return <ProvenanceIcon aria-hidden className="size-3.5 text-muted-foreground-subtle" />;
  }
  return (
    figure.confidence && (
      <SOFT_FIGURE_ICON aria-hidden className="size-3.5 text-muted-foreground-subtle" />
    )
  );
};

/** A component's figure on one line. Free text is a note, not a figure, and is not drawn here. */
export function ParamLine({ figure }: ParamLineProps) {
  const fieldId = useId();
  const { spec } = figure;
  if (spec.kind === "text") return null;

  // The union is narrowed by `kind`, but the lookup table cannot prove to the
  // compiler that it picked the matching renderer, so this is asserted once
  // here rather than repeated as a cast in each arm above.
  const Field = FIELDS[spec.kind] as (props: FieldProps<Param>) => ReactNode;
  const about = [toAbout(figure, spec.label)];
  const mark = toFieldMark(figure);

  return (
    <SettingLine label={spec.label} htmlFor={fieldId} about={about}>
      <Field
        spec={spec}
        value={figure.value}
        id={fieldId}
        onChange={figure.onChange}
        onClear={figure.onClear}
        mark={mark}
      />
    </SettingLine>
  );
}

/** A p50 and a p99 of one time on one line, the unit in the label and the quantile in each field. */
export function ParamPairLine({ figures }: ParamPairLineProps) {
  const name = toPairName(figures[0].spec.label);
  const unit = figures[0].spec.kind === "number" ? figures[0].spec.unit : undefined;
  const labelText = unit === undefined ? name : `${name} (${UNIT_SUFFIX[unit]})`;
  // A pair's fields have no room for a mark beside the quantile, so the line's label carries it.
  const mark = figures.map(toFieldMark).find((each) => each !== undefined);
  const label = (
    <span className="inline-flex items-center gap-1.5">
      {labelText}
      {mark}
    </span>
  );
  const about = figures.map((figure) =>
    toAbout(figure, `${name}, ${PAIR_SUFFIX.exec(figure.spec.label)?.[1] ?? ""}`),
  );

  return (
    <SettingLine label={label} about={about}>
      {figures.map((figure, index) => (
        <LinePart key={figure.spec.key} index={index}>
          <PairField figure={figure} />
        </LinePart>
      ))}
    </SettingLine>
  );
}

function PairField({ figure }: PairFieldProps) {
  const fieldId = useId();
  const { spec } = figure;
  if (spec.kind !== "number") return null;

  const quantile = PAIR_SUFFIX.exec(spec.label)?.[1];
  return (
    <NumberField
      spec={spec}
      value={figure.value}
      id={fieldId}
      onChange={figure.onChange}
      onClear={figure.onClear}
      unit={quantile}
      ariaLabel={`${toPairName(spec.label)}, ${quantile ?? ""}`}
    />
  );
}

/** Whether two figures are the p50 and the p99 of one time, in that order. */
export const isParamPair = (first: Param, second: Param | undefined): boolean =>
  second !== undefined &&
  first.kind === "number" &&
  second.kind === "number" &&
  first.label.endsWith("(p50)") &&
  second.label === first.label.replace("(p50)", "(p99)");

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
  connections: "connections",
  requests: "requests",
  jobs: "jobs",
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

  // A note has its own group, `NotesGroup`, and never reaches a line.
  text: () => null,
};

function NumberField({
  spec,
  value,
  id,
  onChange,
  onClear,
  unit: shownUnit,
  mark,
  ariaLabel,
}: FieldProps<NumberParam>) {
  const descriptionId = useLineDescription();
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
  const unit = shownUnit ?? (spec.unit === undefined ? undefined : UNIT_SUFFIX[spec.unit]);

  return (
    <Input
      id={id}
      type="number"
      className="font-mono"
      min={shownMin}
      max={shownMax}
      step={shownStep}
      unit={unit}
      mark={mark}
      aria-label={ariaLabel}
      aria-describedby={descriptionId}
      value={text}
      onChange={(event) => {
        handleChange(event.target.value);
      }}
      onBlur={handleBlur}
    />
  );
}
