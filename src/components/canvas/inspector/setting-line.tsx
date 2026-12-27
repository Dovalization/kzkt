"use client";

import { createContext, useContext, useEffect, useId, useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import {
  PanelCardBody,
  PanelCardFigure,
  PanelCardFooter,
  PanelCardHeader,
  PanelCardTitle,
} from "@/components/ui/panel";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { SectionHeading } from "@/components/ui/section-heading";
import { SelectTrigger } from "@/components/ui/select";
import { cn } from "@/shared/utils/cn";

import {
  focusAfter,
  HOVER_OPEN_DELAY_MS,
  openListeners,
  placeBesideTheInspector,
} from "./beside-the-inspector";
import { SOURCE } from "./figure-source";
import { SourceChoice } from "./source-choice";
import { useWayToThePanel } from "./use-way-to-the-panel";

import type { PanelPlace } from "./beside-the-inspector";
import type { LineSource } from "./source-choice";
import type {
  ComponentProps,
  FocusEvent,
  KeyboardEvent,
  PointerEvent,
  ReactElement,
  ReactNode,
} from "react";

/** What the panel beside the inspector says about one field of a line. */
export interface LineAbout {
  /** The setting's full name, as "Service time, p99". */
  name: string;
  help?: string | undefined;
  /** The field's value with its unit, at the right of the panel's title. */
  figure?: string | undefined;
  /** One more sentence, as how good the registry's figure is. */
  note?: string | undefined;
  /** The mark of the figure's source, before the note. The light bulb when there is none. */
  noteIcon?: ReactElement | undefined;
  source?: LineSource | undefined;
}

interface SettingGroupProps {
  /** Absent for the lines that follow the header, as the name and the component. */
  heading?: string;
  /** A control at the right end of the heading line, as the switch that turns a group's lines on. */
  action?: ReactNode;
  /** Quiet words after the heading that qualify every field under it, as "per replica". */
  subtitle?: string | undefined;
  /** Whether the group is a region named by its heading, as one request class's block. */
  isRegion?: boolean;
  children: ReactNode;
}

interface SettingGridProps {
  /** Six lets a setting take a third or two thirds through `columnClassName`. */
  columns?: 3 | 6;
  children: ReactNode;
}

/** Where a setting's label stands: beside its field, or above it on a `SettingGrid`. */
export type LabelPlacement = "beside" | "above";

/** The columns of a `SettingGrid` that one setting takes. */
export type ColumnSpan = 1 | 2 | 3;

interface SettingLineProps {
  label: ReactNode;
  /** Whether the line is one control across the panel, as a list, with its label as its heading. */
  isWide?: boolean;
  labelPlacement?: LabelPlacement;
  /** With the label above, the columns of the grid that the setting takes. */
  columnSpan?: ColumnSpan;
  /** With the label above, a control after the label, as the link of a request class. */
  labelEnd?: ReactNode;
  /** With the label above, a span of its own in place of `columnSpan`, as on a grid of six. */
  columnClassName?: string;
  /** The field the label names. Absent for a line of several fields, each named on its own. */
  htmlFor?: string;
  /** One for each field of the line, in the order of the fields. */
  about?: readonly LineAbout[] | undefined;
  children: ReactNode;
}

interface LinePartProps {
  /** The field's place in the line's `about`. */
  index: number;
  className?: string;
  children: ReactNode;
}

export type LineInputProps = ComponentProps<typeof Input>;

export type LineSelectTriggerProps = ComponentProps<typeof SelectTrigger>;

interface LineDescriptions {
  getDescriptionId: (index: number) => string | undefined;
}

const COLUMN_SPAN: Record<ColumnSpan, string> = {
  1: "col-span-1",
  2: "col-span-2",
  3: "col-span-3",
};

const LineContext = createContext<LineDescriptions | undefined>(undefined);
const PartIndexContext = createContext(0);

/** The id of the hidden help of the field this is called in, for its `aria-describedby`. */
export const useLineDescription = (): string | undefined => {
  const line = useContext(LineContext);
  const index = useContext(PartIndexContext);
  return line?.getDescriptionId(index);
};

const toPartIndex = (target: EventTarget): number => {
  if (!(target instanceof Element)) return 0;
  return Number(target.closest("[data-line-part]")?.getAttribute("data-line-part") ?? "0");
};

const describe = (about: LineAbout): string =>
  [about.help, about.note, about.source && `Source: ${SOURCE[about.source.source].label}.`]
    .filter(Boolean)
    .join(" ");

/** A group of settings, under a heading with 8 px beneath it. */
export function SettingGroup({
  heading,
  action,
  subtitle,
  isRegion = false,
  children,
}: SettingGroupProps) {
  const headingId = useId();
  const region = isRegion ? { "aria-labelledby": headingId } : {};

  return (
    <section className="flex flex-col p-4" {...region}>
      {heading !== undefined && (
        <div className="mb-2 flex items-center justify-between gap-3">
          {subtitle === undefined ? (
            <SectionHeading id={headingId}>{heading}</SectionHeading>
          ) : (
            <div className="flex items-baseline gap-1.5">
              <SectionHeading id={headingId} aria-label={`${heading ?? ""}, ${subtitle}`}>
                {heading}
              </SectionHeading>
              <span aria-hidden className="font-sans text-sm text-muted-foreground">
                {subtitle}
              </span>
            </div>
          )}
          {action}
        </div>
      )}
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

/** Settings on three equal columns, each label above its field, so the fields of a column align. */
export function SettingGrid({ columns = 3, children }: SettingGridProps) {
  return (
    <div className={cn("grid gap-3", columns === 6 ? "grid-cols-6" : "grid-cols-3")}>
      {children}
    </div>
  );
}

/** One field of a line that holds several, as the p50 of a p50 and p99 pair. */
export function LinePart({ index, className, children }: LinePartProps) {
  return (
    <PartIndexContext.Provider value={index}>
      <div data-line-part={index} className={cn("min-w-0 flex-1", className)}>
        {children}
      </div>
    </PartIndexContext.Provider>
  );
}

/**
 * Marks a control that shows a tooltip of its own, as a link. The line's panel stays closed while
 * the pointer or the focus is on it, so one panel shows at a time.
 */
export const OWN_TOOLTIP_ATTRIBUTE = "data-own-tooltip";

function isOnOwnTooltip(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${OWN_TOOLTIP_ATTRIBUTE}]`) !== null;
}

/**
 * One setting on one line: the label on the left, the field on the right.
 *
 * Its help and its source are in a panel beside the inspector, level with the line. A focus opens
 * it at once, and a pointer that rests on the line opens it after a moment. Tab from a field with a
 * source goes into the panel, the next Tab leaves it for the next field, and Escape returns to the
 * field. Tab from a field with no source goes to the next field: the panel's focus guards would
 * send it to the top of the page, since a panel on the grid has a measured anchor and no element.
 * Escape in the field closes the panel.
 */
const OPEN_MENU_TRIGGER = '[role="combobox"][aria-expanded="true"]';

/** The keys that open a select's menu from its trigger. */
const MENU_OPENING_KEYS = new Set(["Enter", " ", "ArrowDown", "ArrowUp"]);

const isMenuTrigger = (target: EventTarget): boolean =>
  target instanceof Element && target.closest('[role="combobox"]') !== null;

export function SettingLine({
  label,
  isWide = false,
  labelPlacement = "beside",
  columnSpan = 3,
  labelEnd,
  columnClassName,
  htmlFor,
  about = [],
  children,
}: SettingLineProps) {
  const lineId = useId();
  const lineRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const entryRef = useRef<HTMLButtonElement>(null);
  const fieldRef = useRef<HTMLElement | null>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const isPressedRef = useRef(false);
  const isFocusByPressRef = useRef(false);
  const [isOpen, setOpen] = useState(false);
  const [placement, setPlacement] = useState<PanelPlace | undefined>(undefined);
  const [activeIndex, setActiveIndex] = useState(0);
  const active = about[activeIndex] ?? about[0];
  const hasPanel = active !== undefined && describe(active) !== "";
  const hasPanelBody = active?.help !== undefined || active?.source !== undefined;

  useEffect(() => {
    const handleOtherOpen = (openerId: string): void => {
      if (openerId !== lineId) setOpen(false);
    };
    openListeners.add(handleOtherOpen);
    return () => {
      openListeners.delete(handleOtherOpen);
      window.clearTimeout(timerRef.current);
    };
  }, [lineId]);

  const open = (): void => {
    openListeners.forEach((listener) => {
      listener(lineId);
    });
    setPlacement(placeBesideTheInspector(lineRef.current));
    setOpen(true);
  };

  const schedule = (action: () => void, delayMs: number): void => {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(action, delayMs);
  };

  const isInside = (node: unknown): boolean =>
    node instanceof Node &&
    (lineRef.current?.contains(node) === true || panelRef.current?.contains(node) === true);

  // A field that a press focused lets its panel go with the pointer. One the keyboard focused keeps
  // it while the user types, and so does a control focused in the panel.
  const handlePointerAway = (): void => {
    const focused = document.activeElement;
    const isFocusInPanel = panelRef.current?.contains(focused) === true;
    const isFieldKept = lineRef.current?.contains(focused) === true && !isFocusByPressRef.current;
    if (!isFocusInPanel && !isFieldKept) setOpen(false);
  };

  const openForFocus = (event: FocusEvent<HTMLDivElement>): void => {
    // React passes focus up from a portalled popup, as a select's list, which is not this line.
    if (!lineRef.current?.contains(event.target)) return;
    // A press on a select opens its menu, and the panel would cover it.
    if (isPressedRef.current && isMenuTrigger(event.target)) {
      window.clearTimeout(timerRef.current);
      isPressedRef.current = false;
      return;
    }

    window.clearTimeout(timerRef.current);
    if (isOnOwnTooltip(event.target)) {
      setOpen(false);
      return;
    }
    setActiveIndex(toPartIndex(event.target));
    fieldRef.current = event.target;
    isFocusByPressRef.current = isPressedRef.current;
    isPressedRef.current = false;
    open();
  };

  const leaveTowardThePanel = useWayToThePanel({
    getTrigger: () => lineRef.current,
    getPanel: () => panelRef.current,
    onAway: handlePointerAway,
  });

  const handleLineLeave = (): void => {
    window.clearTimeout(timerRef.current);
    if (isOpen) leaveTowardThePanel();
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>): void => {
    if (!isInside(event.relatedTarget)) setOpen(false);
  };

  // Every move starts the wait again, so the panel opens once the pointer rests, and a pointer that
  // crosses the line on its way elsewhere opens nothing.
  const handleLinePress = (event: PointerEvent<HTMLDivElement>): void => {
    isPressedRef.current = true;
    if (isMenuTrigger(event.target)) window.clearTimeout(timerRef.current);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const isOverOwnLine = lineRef.current?.contains(event.target as Node) === true;
    const hasOpenMenu = lineRef.current?.querySelector(OPEN_MENU_TRIGGER) != null;
    if (!isOverOwnLine || hasOpenMenu) {
      window.clearTimeout(timerRef.current);
      return;
    }
    if (isOnOwnTooltip(event.target)) {
      window.clearTimeout(timerRef.current);
      setOpen(false);
      return;
    }
    if (!isInside(document.activeElement)) setActiveIndex(toPartIndex(event.target));
    if (!isOpen) schedule(open, HOVER_OPEN_DELAY_MS);
  };

  const handleLineKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!lineRef.current?.contains(event.target as Node)) return;

    const isOpeningMenu = isMenuTrigger(event.target) && MENU_OPENING_KEYS.has(event.key);
    if (isOpen && isOpeningMenu) setOpen(false);

    if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }

    const isTabForward = event.key === "Tab" && !event.shiftKey && isOpen && hasPanel;
    if (!isTabForward) return;

    event.preventDefault();
    const field = event.target as HTMLElement;
    const part = about[toPartIndex(field)];
    const entry = entryRef.current;
    if (part?.source === undefined || entry === null) {
      focusAfter(field, panelRef.current);
      return;
    }
    fieldRef.current = field;
    entry.focus();
  };

  const handlePanelKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const field = fieldRef.current;
    const isLeavingKey = event.key === "Escape" || event.key === "Tab";
    if (field === null || !isLeavingKey) return;

    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Tab" && !event.shiftKey) {
      focusAfter(field, panelRef.current);
      return;
    }
    field.focus();
  };

  const lineDescriptions: LineDescriptions = {
    getDescriptionId: (index) => {
      const each = about[index];
      return each && describe(each) !== "" ? `${lineId}-${String(index)}` : undefined;
    },
  };
  const isAbove = labelPlacement === "above";
  const labelClassName = isAbove
    ? "shrink-0 text-xs text-muted-foreground [&_svg]:size-3"
    : "text-sm text-muted-foreground";
  const labelElement =
    htmlFor === undefined ? (
      <span className={labelClassName}>{label}</span>
    ) : (
      <label htmlFor={htmlFor} className={labelClassName}>
        {label}
      </label>
    );

  // Above its label, the field fills the columns it takes.
  const fieldClassName = isAbove ? "grid min-w-0" : "flex min-w-0 items-center gap-2";

  const lineClassName = isAbove
    ? cn("flex min-w-0 flex-col gap-1.5", columnClassName ?? COLUMN_SPAN[columnSpan])
    : cn("grid items-center gap-x-3", isWide ? "grid-cols-1" : "grid-cols-[9.25rem_minmax(0,1fr)]");

  return (
    <LineContext.Provider value={lineDescriptions}>
      <div
        ref={lineRef}
        data-setting-line=""
        className={lineClassName}
        onFocus={openForFocus}
        onBlur={handleBlur}
        onKeyDown={handleLineKey}
        onPointerMove={handlePointerMove}
        onPointerDown={handleLinePress}
        onPointerLeave={handleLineLeave}
      >
        {isAbove ? (
          <div className="flex h-5 min-w-0 items-center gap-1">
            {labelElement}
            {labelEnd}
          </div>
        ) : (
          !isWide && labelElement
        )}
        <div className={fieldClassName}>{children}</div>
        {about.map((each, index) => (
          <span key={each.name} id={`${lineId}-${String(index)}`} className="sr-only">
            {describe(each)}
          </span>
        ))}
        {hasPanel && (
          <Popover open={isOpen}>
            <PopoverContent
              ref={panelRef}
              {...placement}
              initialFocus={false}
              finalFocus={false}
              aria-label={active.name}
              className="w-96 gap-0 overflow-hidden p-0 ring-border"
              onPointerEnter={() => {
                window.clearTimeout(timerRef.current);
              }}
              onPointerLeave={leaveTowardThePanel}
              onKeyDown={handlePanelKey}
              onBlur={handleBlur}
            >
              <PanelCardHeader>
                <PanelCardTitle className="flex-1">{active.name}</PanelCardTitle>
                {active.figure !== undefined && <PanelCardFigure>{active.figure}</PanelCardFigure>}
              </PanelCardHeader>
              {hasPanelBody && (
                <PanelCardBody>
                  {active.help !== undefined && <p>{active.help}</p>}
                  {active.source !== undefined && (
                    <SourceChoice {...active.source} entryRef={entryRef} />
                  )}
                </PanelCardBody>
              )}
              {active.note !== undefined && (
                <PanelCardFooter {...(active.noteIcon && { icon: active.noteIcon })}>
                  {active.note}
                </PanelCardFooter>
              )}
            </PopoverContent>
          </Popover>
        )}
      </div>
    </LineContext.Provider>
  );
}

/** An input on a line, described by the line's hidden help. */
export function LineInput(props: LineInputProps) {
  const descriptionId = useLineDescription();
  return <Input aria-describedby={descriptionId} {...props} />;
}

/** A select's trigger on a line, described by the line's hidden help. */
export function LineSelectTrigger(props: LineSelectTriggerProps) {
  const descriptionId = useLineDescription();
  return <SelectTrigger aria-describedby={descriptionId} {...props} />;
}

/** A label with its source mark 4 px after the last word, so the mark never stands on a line alone. */
export const toMarkedLabel = (label: string, mark: ReactNode): ReactNode => {
  if (mark === undefined || mark === null) return label;
  const lastSpace = label.lastIndexOf(" ");
  const head = label.slice(0, lastSpace + 1);
  const lastWord = label.slice(lastSpace + 1);
  return (
    <span>
      {head}
      <span className="whitespace-nowrap">
        {lastWord}
        <span className="ml-1 inline-flex align-[-0.2em]">{mark}</span>
      </span>
    </span>
  );
};
