import { Pencil, RotateCcw } from "lucide-react";

import { PROVENANCE_ICON } from "@/components/ui/icons";

import type { ProvenanceSource } from "kzkt/primitives";
import type { LucideIcon } from "lucide-react";

export type FigureSource = "default" | "stated" | ProvenanceSource;

/** A user chooses one of these. Only an import writes `derived` or `assumed`. */
export type ChosenSource = "default" | "stated" | "measured";

export const toFigureSource = (
  value: unknown,
  provenance: ProvenanceSource | undefined,
): FigureSource => provenance ?? (value === undefined ? "default" : "stated");

export const SOURCE: Record<FigureSource, { label: string; explains: string; Icon: LucideIcon }> = {
  default: { label: "Default", explains: "A typical value for this component.", Icon: RotateCcw },
  stated: { label: "Assumed", explains: "You picked it. It is not measured.", Icon: Pencil },
  measured: {
    label: "Measured",
    explains: "You measured it in your own system.",
    Icon: PROVENANCE_ICON.measured,
  },
  derived: {
    label: "Derived",
    explains: "The import computed this from its input.",
    Icon: PROVENANCE_ICON.derived,
  },
  assumed: {
    label: "Inferred",
    explains: "Not in your file. Check it, because the results depend on it.",
    Icon: PROVENANCE_ICON.assumed,
  },
};

export const isChosenSource = (source: unknown): source is ChosenSource =>
  source === "default" || source === "stated" || source === "measured";

export const isFromOutside = (source: FigureSource): source is ProvenanceSource =>
  source !== "default" && source !== "stated";

/** The source in force leads the list when a user cannot choose it. */
export const listSources = (
  source: FigureSource,
  offered: readonly ChosenSource[],
): readonly FigureSource[] =>
  isChosenSource(source) && offered.includes(source) ? offered : [source, ...offered];
