import { ArrowRight } from "lucide-react";

import { getSubjectId } from "@/board/subject-links";
import { cn } from "@/shared/utils/cn";

import { splitFigure } from "./inspector/inspector-header";
import { SubjectIcon, SubjectLink } from "./subject-link";

import type { SettingChange, SubjectChange } from "./fix-changes";
import type { Design } from "kzkt/design/design";
import type { FigureMove, FigureTone } from "kzkt/simulation/figure-moves";
import type { ReactNode } from "react";

/**
 * The two lists of a fix preview: what changes on each node and edge, and what the whole design does
 * with it. Both are on one grid, so each arrow of the window is under the one above it.
 */

const LINE = "col-span-full grid grid-cols-subgrid items-baseline leading-6";

const FIGURE_TONE: Record<FigureTone, string> = {
  better: "text-improved",
  worse: "text-destructive",
  neutral: "text-foreground",
};

interface FixLinesProps {
  changes: readonly SubjectChange[];
  moves: readonly FigureMove[];
  design: Design;
  /** Runs after a click on a node or an edge has selected it. */
  onSelect: () => void;
  /** What the whole design section says where no figure moves. */
  noMoveNote: ReactNode;
}

interface SubjectBlockProps {
  change: SubjectChange;
  design: Design;
  onSelect: () => void;
}

interface ChangeLineProps {
  change: SettingChange;
  tone?: FigureTone;
  /** Under the name of a node or an edge, past its icon. */
  isIndented?: boolean;
}

interface SectionHeadingProps {
  children: ReactNode;
}

interface ValueProps {
  value: string;
  className: string;
}

export function FixLines({ changes, moves, design, onSelect, noMoveNote }: FixLinesProps) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto]">
      <SectionHeading>What changes</SectionHeading>
      {changes.map((change) => {
        const subjectId = getSubjectId(change.subject);
        return <SubjectBlock key={subjectId} change={change} design={design} onSelect={onSelect} />;
      })}

      <div className="col-span-full -mx-4 my-2.5 border-t border-border/70" />
      <SectionHeading>Whole design</SectionHeading>
      {moves.length === 0 && (
        <p className="col-span-full leading-6 text-muted-foreground">{noMoveNote}</p>
      )}
      {moves.map((move) => (
        <ChangeLine key={move.label} change={move} tone={move.tone} />
      ))}
    </div>
  );
}

function SectionHeading({ children }: SectionHeadingProps) {
  return <h3 className="col-span-full mb-1 leading-5 font-semibold text-foreground">{children}</h3>;
}

function SubjectBlock({ change, design, onSelect }: SubjectBlockProps) {
  return (
    <div className="col-span-full grid grid-cols-subgrid not-first-of-type:mt-1.5">
      <div className="col-span-full flex min-w-0 items-center gap-2 leading-6 [&>svg]:size-3.75 [&>svg]:shrink-0 [&>svg]:text-canvas-edge">
        <SubjectIcon subject={change.subject} design={design} />
        <SubjectLink
          subject={change.subject}
          isOneLine
          onSelect={onSelect}
          className="font-normal"
        />
      </div>
      {change.settings.map((setting) => (
        <ChangeLine key={setting.label} change={setting} isIndented />
      ))}
    </div>
  );
}

/** One value before and after. A screen reader hears "Timeout None to 97ms". */
function ChangeLine({ change, tone = "neutral", isIndented = false }: ChangeLineProps) {
  return (
    <div data-slot="fix-line" className={LINE}>
      <span className={cn("min-w-0 truncate text-muted-foreground", isIndented && "pl-5.75")}>
        {change.label}
      </span>{" "}
      <Value value={change.before} className="pl-3 text-right text-muted-foreground" />{" "}
      <span className="flex w-8.5 justify-center self-center text-muted-foreground-subtle">
        <ArrowRight aria-hidden className="size-3.25" />
        <span className="sr-only">to</span>
      </span>{" "}
      <Value value={change.after} className={FIGURE_TONE[tone]} />
    </div>
  );
}

/** A figure in the figure font with its unit small, or a word as it is. */
function Value({ value, className }: ValueProps) {
  const { figure, unit } = splitFigure(value);
  const isFigure = /\d/.test(figure);

  return (
    <span className={cn("whitespace-nowrap", className)}>
      <span className={cn(isFigure && "font-mono tabular-nums")}>{figure}</span>
      {unit && <span className="ml-1 text-xs text-muted-foreground-subtle">{unit}</span>}
    </span>
  );
}
