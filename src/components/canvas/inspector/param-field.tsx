"use client";

import type { ParamSpec } from "@/engine/schema";
import type { ReactNode } from "react";

type ParamValue = number | string | boolean;

interface ParamFieldProps {
  spec: ParamSpec;
  /** Absent means the registry default is in force — sparseness made visible. */
  value: ParamValue | undefined;
  onChange: (value: ParamValue) => void;
}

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
  number: ({ spec, value, onChange }) => (
    <input
      type="number"
      className="w-full rounded border border-border bg-background px-2 py-1 font-mono text-xs"
      min={spec.min}
      max={spec.max}
      step={spec.step ?? 1}
      value={typeof value === "number" ? value : spec.default}
      onChange={(event) => {
        onChange(Number(event.target.value));
      }}
    />
  ),

  enum: ({ spec, value, onChange }) => (
    <select
      className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
      value={typeof value === "string" ? value : spec.default}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    >
      {spec.options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),

  boolean: ({ spec, value, onChange }) => (
    <input
      type="checkbox"
      checked={typeof value === "boolean" ? value : spec.default}
      onChange={(event) => {
        onChange(event.target.checked);
      }}
    />
  ),

  text: ({ spec, value, onChange }) => (
    <textarea
      className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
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

  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{spec.label}</span>
      <Field spec={spec} value={value} onChange={onChange} />
      {spec.help && <span className="text-[11px] text-muted-foreground/70">{spec.help}</span>}
    </label>
  );
}
