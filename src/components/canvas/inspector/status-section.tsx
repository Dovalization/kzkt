"use client";

import { useLayoutEffect, useRef, useState } from "react";

import { PlainNamesContext } from "@/components/ui/plain-names";
import { SpokenFigure } from "@/components/ui/spoken-figure";
import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip";
import { TEXT_TONE } from "@/shared/lib/colours";
import { toSpokenFigure } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { HoverPanel } from "../hover-panel";
import { splitFigure } from "./inspector-header";
import { NoValue } from "./reading";

import type { Tone } from "@/shared/lib/colours";
import type { FocusEvent, ReactNode } from "react";

export type StatusSize = "inspector" | "card";

/** A card of a node link is itself a link, so the names in it are text with nothing to press. */
export type NameAs = "link" | "text";

export interface StatusFigure {
  label: string;
  /** With its unit: "815 ms", "50%". */
  value: string;
  /** Why the model has no figure here, which the figure shows as a muted "—". */
  noValueReason?: string | undefined;
  /** The value is words, as "none", so it keeps the sans face and has no unit. */
  isWords?: boolean | undefined;
  /** The label as a dotted name, which opens why the figure is what it is. */
  source?: ReactNode;
  tone?: Tone | undefined;
}

export type StatusForm = "section" | "line";

interface CutTextProps {
  text: string;
}

interface StatusSectionProps {
  size?: StatusSize | undefined;
  nameAs?: NameAs | undefined;
  /** The icon of the status, which the section sizes. */
  icon: ReactNode;
  /** The status word, or the dotted word that opens the panel of the status. */
  word: ReactNode;
  /** The one thing that says why, or what to look at: a cause, the issues, or "no issues". */
  wayOut: ReactNode;
  corner?: StatusCorner | undefined;
  /** The bar from edge to edge, under the two lines. */
  bar?: ReactNode;
  figures: readonly StatusFigure[];
  /** Nothing to measure: no traffic, or down. The bar and the figures fold away. */
  isCompact?: boolean | undefined;
}

interface StatusLineProps {
  icon: ReactNode;
  word: ReactNode;
  /** The bar of the whole form, drawn as a thin line. None while there is nothing to measure. */
  bar?: ReactNode;
}

interface CornerFigureProps {
  figure: ReactNode;
  unitClassName: string;
}

interface StatusFiguresProps {
  figures: readonly StatusFigure[];
  size: StatusSize;
}

interface StatusFigureBlockProps {
  figure: StatusFigure;
  size: StatusSize;
  /** A fixed width, where the figures do not stand on columns. */
  className: string | undefined;
}

export interface StatusCorner {
  figure: ReactNode;
  /** The name of the figure under it, or its dotted name. */
  name: ReactNode;
}

/** The sizes of each form, in one place, so that a second form is one row. */
const SIZE: Record<
  StatusSize,
  {
    margin: string;
    icon: string;
    word: string;
    corner: string;
    second: string;
    label: string;
    figure: string;
    unit: string;
    block: string;
    blockOfFour: string;
  }
> = {
  inspector: {
    margin: "px-4",
    icon: "[&_svg]:size-4.5",
    word: "text-base font-semibold",
    corner: "text-base",
    second: "text-sm",
    label: "text-xs",
    figure: "text-base",
    unit: "text-xs",
    block: "w-16.5",
    blockOfFour: "w-15.5",
  },
  card: {
    margin: "px-3",
    icon: "[&_svg]:size-4",
    word: "text-sm font-medium",
    corner: "text-sm font-medium",
    second: "text-xs",
    label: "text-xs",
    figure: "text-sm",
    unit: "text-xs",
    block: "w-16.5",
    blockOfFour: "w-15.5",
  },
};

/** A share takes its sign as a unit here, as every other figure in the row has one. */
const splitStatusFigure = (value: string) =>
  value.endsWith("%") ? { figure: value.slice(0, -1), unit: "%" } : splitFigure(value);

/** The last block stands at the right edge, so that the figures end on the line of the corner. */
const LAST_BLOCK = "w-15.5";

/**
 * The status on one line, for a compact header: the icon and the word, then the bar as the
 * header's lower edge. It gives two cells to the header's grid, in the areas `status` and `bar`.
 */
export function StatusLine({ icon, word, bar }: StatusLineProps) {
  return (
    <>
      <span
        data-slot="status-line"
        className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-foreground [grid-area:status] [&_svg]:size-4"
      >
        <span data-flip="icon" className="flex">
          {icon}
        </span>
        <span data-flip="word" className="flex min-w-0">
          {word}
        </span>
      </span>
      {bar && (
        <div data-size="edge" data-flip="bar" className="-mx-4 [grid-area:bar]">
          {bar}
        </div>
      )}
    </>
  );
}

/**
 * The status of a node or an edge, as a section of the inspector: the status and why, a figure in
 * the corner, the bar, and the figures. It has no frame: it stands on the inspector's own margins,
 * and only the bar goes from edge to edge.
 */
export function StatusSection({
  size = "inspector",
  nameAs = "link",
  icon,
  word,
  wayOut,
  corner,
  bar,
  figures,
  isCompact = false,
}: StatusSectionProps) {
  const sizes = SIZE[size];
  const isText = nameAs === "text";
  const hasMeasures = Boolean(bar) || figures.length > 0;
  const wordRef = useRef<HTMLSpanElement>(null);
  const measuresRef = useRef<HTMLDivElement>(null);

  const isFocusInMeasures = useRef(false);
  const recordWhereTheFocusIs = (event: FocusEvent<HTMLDivElement>): void => {
    isFocusInMeasures.current = measuresRef.current?.contains(event.target) ?? false;
  };

  // A name that folds away with the focus, or that the fold replaces, would leave the keyboard on
  // the page, so the status word takes the focus.
  useLayoutEffect(() => {
    if (!isCompact || !isFocusInMeasures.current) return;
    isFocusInMeasures.current = false;
    const focused = document.activeElement;
    const isFocusLost = focused === null || focused === document.body;
    if (!isFocusLost && !measuresRef.current?.contains(focused)) return;
    wordRef.current?.querySelector<HTMLElement>("button, a[href]")?.focus();
  }, [isCompact]);

  const section = (
    <div
      data-slot="status-section"
      data-size={size}
      data-name-as={nameAs}
      data-compact={isCompact}
      onFocus={recordWhereTheFocusIs}
      // A card is itself a link, so no name in it looks like one.
      className={cn("flex flex-col py-3", isText && "**:no-underline")}
    >
      <div className={cn("grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-2", sizes.margin)}>
        <span className={cn("flex h-6 items-center", sizes.icon)}>
          <span data-flip="icon" className="flex">
            {icon}
          </span>
        </span>
        <span
          ref={wordRef}
          className={cn("flex h-6 min-w-0 items-center text-foreground", sizes.word)}
        >
          <span data-flip="word" className="flex min-w-0">
            {word}
          </span>
        </span>
        {corner ? (
          <span
            data-slot="status-corner"
            className={cn("flex h-6 items-center justify-end font-mono tabular-nums", sizes.corner)}
          >
            <CornerFigure figure={corner.figure} unitClassName={sizes.unit} />
          </span>
        ) : (
          <span />
        )}
        <span aria-hidden className="relative h-5">
          <span className="absolute -top-0.5 left-[8.5px] h-3 w-2.5 rounded-bl-[4px] border-b border-l border-muted-foreground-subtle" />
        </span>
        <span
          data-slot="status-way-out"
          className={cn(
            "flex min-w-0 items-baseline gap-1 overflow-x-clip whitespace-nowrap text-muted-foreground",
            sizes.second,
          )}
        >
          {typeof wayOut === "string" ? <CutText text={wayOut} /> : wayOut}
        </span>
        {corner && (
          <span
            data-slot="status-corner-name"
            className={cn("text-right whitespace-nowrap text-muted-foreground", sizes.second)}
          >
            {corner.name}
          </span>
        )}
      </div>

      {hasMeasures && (
        <div
          ref={measuresRef}
          data-slot="status-measures"
          inert={isCompact}
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
            isCompact ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]",
          )}
        >
          <div className="flex min-h-0 flex-col gap-3 overflow-hidden pt-3">
            {bar && <div data-flip="bar">{bar}</div>}
            {figures.length > 0 && <StatusFigures figures={figures} size={size} />}
          </div>
        </div>
      )}
    </div>
  );

  return <PlainNamesContext value={isText}>{section}</PlainNamesContext>;
}

/** Text that its column cuts, with the whole of it on a hover or a focus, as a cut name has. */
function CutText({ text }: CutTextProps) {
  const [isOpen, setOpen] = useState(false);
  const [isCut, setCut] = useState(false);
  const textRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const shown = textRef.current;
    if (!shown) return;
    const handleResize = () => setCut(shown.scrollWidth > shown.clientWidth);
    handleResize();
    const observer = new ResizeObserver(handleResize);
    observer.observe(shown);
    return () => observer.disconnect();
  }, [text]);

  const handleOpenChange = (open: boolean) => setOpen(open && isCut);

  return (
    <Tooltip open={isOpen} onOpenChange={handleOpenChange}>
      <TooltipTrigger
        render={
          <span
            ref={textRef}
            tabIndex={isCut ? 0 : undefined}
            className="min-w-0 truncate rounded-sm focus-ring"
          />
        }
      >
        {text}
      </TooltipTrigger>
      <HoverPanel tone="status-idle" width="chip" side="top" className="font-sans text-xs">
        {text}
      </HoverPanel>
    </Tooltip>
  );
}

function StatusFigures({ figures, size }: StatusFiguresProps) {
  const sizes = SIZE[size];
  // Three figures in the inspector stand on the three columns of the fields under them.
  const isOnTheFieldColumns = size === "inspector" && figures.length === 3;
  return (
    <dl
      className={cn(
        isOnTheFieldColumns ? "grid grid-cols-3 gap-3" : "flex justify-between",
        sizes.margin,
      )}
    >
      {figures.map((figure, index) => {
        const isLast = index === figures.length - 1;
        const width = figures.length > 3 ? sizes.blockOfFour : sizes.block;
        const blockWidth = isLast ? LAST_BLOCK : width;
        return (
          <StatusFigureBlock
            key={figure.label}
            figure={figure}
            size={size}
            className={isOnTheFieldColumns ? undefined : blockWidth}
          />
        );
      })}
    </dl>
  );
}

/** A unit in the corner is smaller and muted, as under the bar: "1.7k rps". A share keeps its sign. */
function CornerFigure({ figure, unitClassName }: CornerFigureProps) {
  if (typeof figure !== "string") return figure;

  const { figure: number, unit } = splitFigure(figure);
  return (
    <>
      {number}
      {unit && (
        <span className={cn("ml-1 font-sans text-muted-foreground-subtle", unitClassName)}>
          {unit}
        </span>
      )}
    </>
  );
}

function StatusFigureBlock({ figure, size, className }: StatusFigureBlockProps) {
  const sizes = SIZE[size];
  const { figure: number, unit } = splitStatusFigure(figure.value);
  const spokenNumber = toSpokenFigure(number);
  const tone = figure.tone && TEXT_TONE[figure.tone];
  const wordsClassName = cn("text-foreground", sizes.figure);

  return (
    <div data-slot="status-figure" className={cn("flex shrink-0 flex-col gap-0.5", className)}>
      <dt className={cn("whitespace-nowrap text-muted-foreground", sizes.label)}>
        {figure.source ?? figure.label}
      </dt>
      <dd className="whitespace-nowrap">
        {figure.noValueReason ? (
          <span className={cn("font-mono", sizes.figure)}>
            <NoValue reason={figure.noValueReason} />
          </span>
        ) : figure.isWords ? (
          <span className={wordsClassName}>{figure.value}</span>
        ) : (
          <>
            <span className={cn("font-mono text-foreground tabular-nums", sizes.figure, tone)}>
              <SpokenFigure figure={number} spokenFigure={spokenNumber} />
            </span>
            {unit && (
              <span className={cn("ml-1 text-muted-foreground-subtle", sizes.unit)}>{unit}</span>
            )}
          </>
        )}
      </dd>
    </div>
  );
}
