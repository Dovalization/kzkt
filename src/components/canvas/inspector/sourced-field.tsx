"use client";

import { FigureInfo } from "./figure-source";

import type { ChosenSource, FigureSource } from "./figure-source";
import type { ReactNode } from "react";

interface SourcedFieldProps {
  /** The input's id, which the label names. */
  id: string;
  label: string;
  /** The whole help text, in the ⋯ menu. */
  help: string | undefined;
  /** The line under the input. Absent where a group of fields shows one line for all. */
  helpLine?: string | undefined;
  source: FigureSource;
  offered: readonly ChosenSource[];
  defaultText?: string;
  onSourceChange: (source: ChosenSource) => void;
  /** What else a source marks, as "Marks the timeout for every class." */
  scopeNote?: string | undefined;
  /** A mark after the ⋯, as the registry's confidence in its own figure. */
  mark?: ReactNode;
  children: ReactNode;
}

/** A figure's field: its label, the ⋯ that says what the figure rests on, the input and its help. */
export function SourcedField({
  id,
  label,
  help,
  helpLine,
  source,
  offered,
  defaultText,
  onSourceChange,
  scopeNote,
  mark,
  children,
}: SourcedFieldProps) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2 text-sm text-muted-foreground">
        <span className="flex items-baseline gap-2">
          <label htmlFor={id}>{label}</label>
          <FigureInfo
            figure={label}
            help={help}
            source={source}
            offered={offered}
            {...(defaultText !== undefined && { defaultText })}
            onChoose={onSourceChange}
            scopeNote={scopeNote}
          />
          {mark}
        </span>
      </div>
      {children}
      {helpLine && <span className="text-xs text-muted-foreground-subtle">{helpLine}</span>}
    </div>
  );
}
