"use client";

import { useId } from "react";

import { Input as InputPrimitive } from "@base-ui/react/input";

import { cn } from "@/shared/utils/cn";

import { NumberInput } from "./number-input";

import type { ComponentProps, CSSProperties, ReactNode } from "react";

interface InputProps extends ComponentProps<"input"> {
  /**
   * Drawn inside the field at its right edge, and read with the field's name as its description.
   * Hidden while a placeholder shows, so "None" never reads "None ms". The unit sits at the edge of
   * the space the field is given, so a narrow field takes its width from a wrapper, not a class.
   * A word in it, such as "requests", is sans, and a sign or a short unit, such as "ms", is mono.
   */
  unit?: string | undefined;
  /** The unit's full word for a screen reader, where `unit` is a short form, as "conn". */
  unitName?: string | undefined;
  /** Keeps the unit while a placeholder shows, for a placeholder that is a figure, such as "70". */
  isUnitShownWithPlaceholder?: boolean;
  /** A mark before the unit, such as what the figure rests on. */
  mark?: ReactNode;
}

/** The units written as a symbol, which are mono. Any other token of letters is a word, and sans. */
const UNIT_SYMBOLS = new Set(["ms", "s", "rps", "B", "KB", "MB", "GB"]);

const isUnitWord = (part: string): boolean => /^[A-Za-z]+$/.test(part) && !UNIT_SYMBOLS.has(part);

function Input({
  className,
  type,
  unit,
  unitName,
  mark,
  isUnitShownWithPlaceholder = false,
  style,
  ...props
}: InputProps) {
  const unitId = useId();
  const Primitive = type === "number" ? NumberInput : InputPrimitive;
  // The text never runs under the unit. The unit is 12 px, where a mono character is 0.45rem wide and
  // a sans one is narrower, plus the unit's gap from the edge. The field's own `ch` is wider, at 14 px.
  // A placeholder hides the unit, so it keeps only the room of the mark.
  const hasAdornment = unit !== undefined || mark !== undefined;
  const markClearance = mark === undefined ? "" : " + 1.25rem";
  const unitClearance: CSSProperties | undefined = hasAdornment
    ? ({
        ...style,
        "--unit-clearance": `calc(${String(unit?.length ?? 0)} * 0.45rem + 1rem${markClearance})`,
        "--placeholder-clearance": `calc(0.625rem${markClearance})`,
      } as CSSProperties)
    : style;
  // Split at the spaces, which are kept, so each word can take the sans.
  const unitParts = unit?.split(/(\s+)/) ?? [];
  const describedBy =
    unit === undefined
      ? props["aria-describedby"]
      : [props["aria-describedby"], unitId].filter(Boolean).join(" ");

  const field = (
    <Primitive
      {...(type === "number" ? {} : { type })}
      data-slot="input"
      className={cn(
        "h-8 w-full min-w-0 rounded-md border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        unit !== undefined && "peer",
        hasAdornment && "pr-(--unit-clearance)",
        hasAdornment &&
          !isUnitShownWithPlaceholder &&
          "placeholder-shown:pr-(--placeholder-clearance)",
        className,
      )}
      {...props}
      style={unitClearance}
      aria-describedby={describedBy}
    />
  );

  if (!hasAdornment) return field;

  return (
    <span className="relative flex">
      {field}
      <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center gap-1.5">
        {mark}
        {unit !== undefined && (
          <span
            id={unitId}
            className={cn(
              "text-xs whitespace-pre text-muted-foreground",
              !isUnitShownWithPlaceholder && "[.peer:placeholder-shown~*_&]:invisible",
            )}
          >
            <span aria-hidden={unitName !== undefined}>
              {unitParts.map((part, index) =>
                part.trim() === "" ? (
                  part
                ) : (
                  <span key={index} className={isUnitWord(part) ? "font-sans" : "font-mono"}>
                    {part}
                  </span>
                ),
              )}
            </span>
            {unitName !== undefined && <span className="sr-only">{unitName}</span>}
          </span>
        )}
      </span>
    </span>
  );
}

export { Input };
