import { STATUS_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

interface ReadingProps {
  label: string;
  /** Pre-formatted, including its unit. This decides layout, never precision. */
  value: string;
  /** Draws the value as a consequence rather than a fact. */
  isWorse?: boolean;
}

/**
 * One labelled number, the way every panel in the inspector states one.
 *
 * Monospaced and right-aligned so a column of them lines up digit for digit —
 * which is the entire reason this is a shared component rather than a class
 * string copied around: a stack of readings that disagree about alignment
 * reads as unrelated facts instead of one measurement.
 */
export function Reading({ label, value, isWorse = false }: ReadingProps) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className={cn("font-mono text-sm", isWorse && TEXT_TONE[STATUS_COLOUR.saturated])}>
        {value}
      </span>
    </div>
  );
}
