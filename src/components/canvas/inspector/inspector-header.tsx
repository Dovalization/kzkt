"use client";

import { createContext, type ReactNode, useEffect, useRef, useState } from "react";

import { CutText } from "@/components/ui/cut-text";
import { SpokenFigure } from "@/components/ui/spoken-figure";
import { TEXT_TONE, type Tone } from "@/shared/lib/colours";
import { toSpokenFigure } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { NoValue } from "./reading";

import type { HeaderReading } from "./node-readings";

interface InspectorHeaderProps {
  title: string;
  /** Before a solve there is nothing to keep in view, so there is nothing to fold. */
  canCompact: boolean;
  whole: ReactNode;
  compact: ReactNode;
}

interface CompactHeaderProps {
  name: ReactNode;
  /** A control at the right end of the name's line, as the ⋯ menu. */
  actions?: ReactNode;
  /** The status in its one-line form, with the bar as the lower edge. */
  status?: ReactNode;
  /** The two readings that stay, at the right of the status. */
  readings: readonly HeaderReading[];
}

interface HeaderQualifierProps {
  text: string;
}

interface CompactFigureProps {
  value: string;
  noValueReason: string | undefined;
  isWords: boolean | undefined;
  tone: Tone | undefined;
}

/** Where a part that both forms have stands in each, and how much larger it is in the whole one. */
interface PartMove {
  wholePart: HTMLElement;
  compactPart: HTMLElement;
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
}

interface HeaderLayout {
  wholeHeight: number;
  compactHeight: number;
  moves: PartMove[];
  /** The whole form's parts that hold none of the moving ones, which fade on their own. */
  fadingParts: HTMLElement[];
}

/** At this share of the fold, the parts that both forms have are drawn by the compact form. */
const HALF_FOLD = 0.5;
/** The change between the two forms runs by itself for this long, once a scroll has started it. */
const FOLD_DURATION_MS = 350;
/** A scroll past this from the top folds the header, and only the top itself opens it again. */
const FOLDS_AFTER_PX = 4;
/** The compact header always leaves this much to scroll, so the way back to the top is there. */
const KEPT_SCROLL_PX = 24;
/** The whole form is gone at this share of the fold, and the two readings start to show here. */
const WHOLE_GONE_AT = 1 / 2.2;
const READINGS_FROM = 0.55;
/** How far the whole form rises as it fades, and the readings as they show. */
const WHOLE_RISE_PX = 34;
const READINGS_RISE_PX = 14;

const FIGURE_AND_UNIT = /^([<>≈]?[\d.,]+[kM]?%?)\s*(.*)$/;

export const splitFigure = (value: string): { figure: string; unit: string } => {
  const match = FIGURE_AND_UNIT.exec(value);
  return { figure: match?.[1] ?? value, unit: match?.[2] ?? "" };
};

/** A field in the header with the focus, a control with the keyboard's focus, or an open popup. */
const HOLDS_THE_FORM = 'input:focus, textarea:focus, :focus-visible, [aria-expanded="true"]';

const prefersReducedMotion = (): boolean =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const clampToUnit = (value: number): number => Math.min(1, Math.max(0, value));

const interpolate = (from: number, to: number, share: number): number => from + (to - from) * share;

const easeInOut = (share: number): number =>
  share < 0.5 ? 2 * share * share : 1 - (-2 * share + 2) ** 2 / 2;

const getFontSize = (element: Element): number =>
  Number.parseFloat(getComputedStyle(element).fontSize);

/** The children of an element that hold no moving part, and the same inside those that do. */
const findFadingParts = (element: Element): HTMLElement[] =>
  [...element.children].flatMap((child): HTMLElement[] => {
    if (!(child instanceof HTMLElement) || child.dataset.flip !== undefined) return [];
    if (child.dataset.hoverOnly !== undefined) return [];
    return child.querySelector("[data-flip]") ? findFadingParts(child) : [child];
  });

const clearMotion = (parts: readonly HTMLElement[]): void => {
  parts.forEach((part) => {
    part.style.transform = "";
    part.style.opacity = "";
    part.style.visibility = "";
  });
};

/** Text grows by its font size; an icon or the bar by its box. */
const getScale = (whole: DOMRect, compact: DOMRect, wholeFont: number, compactFont: number) => {
  const isText = wholeFont !== compactFont && compactFont > 0;
  const boxScale = compact.height === 0 ? 1 : whole.height / compact.height;
  return isText ? wholeFont / compactFont : boxScale;
};

const readLayout = (header: HTMLElement, wholeForm: HTMLElement, compactForm: HTMLElement) => {
  const origin = header.getBoundingClientRect();
  const wholeParts = new Map(
    [...wholeForm.querySelectorAll<HTMLElement>("[data-flip]")].map((part) => [
      part.dataset.flip ?? "",
      part,
    ]),
  );
  const compactParts = [...compactForm.querySelectorAll<HTMLElement>("[data-flip]")];
  const fadingParts = findFadingParts(wholeForm);
  clearMotion([...wholeParts.values(), ...compactParts, ...fadingParts]);
  [...wholeParts.values(), ...compactParts].forEach((part) => {
    part.style.transformOrigin = "0 0";
  });

  const moves = compactParts.flatMap((compactPart): PartMove[] => {
    const wholePart = wholeParts.get(compactPart.dataset.flip ?? "");
    if (!wholePart) return [];
    const whole = wholePart.getBoundingClientRect();
    const compact = compactPart.getBoundingClientRect();
    const scale = getScale(whole, compact, getFontSize(wholePart), getFontSize(compactPart));
    const isBar = compactPart.dataset.flip === "bar";
    return [
      {
        wholePart,
        compactPart,
        offsetX: whole.left - origin.left - (compact.left - origin.left),
        offsetY: whole.top - origin.top - (compact.top - origin.top),
        scaleX: isBar && compact.width > 0 ? whole.width / compact.width : scale,
        scaleY: scale,
      },
    ];
  });

  return {
    wholeHeight: wholeForm.offsetHeight,
    compactHeight: compactForm.offsetHeight,
    moves,
    fadingParts,
  };
};

/**
 * Whether the form of the header that this is drawn in has the pointer and the keys. Both forms
 * are drawn, and a field that both have opens in the live one only.
 */
export const LiveHeaderFormContext = createContext(true);

/**
 * The top of an inspector: a name, a status and the readings, pinned while the form under it
 * scrolls.
 *
 * It has two forms, whole and compact, and never rests between them. A scroll from the top starts
 * the change and a return to the top starts it back; the change then runs by itself, and turns
 * round from where it is when the scroll does. Every part takes part: the parts that both forms have
 * move from one place to the other, the rest of the whole form fades in the first half, the two
 * readings of the compact form show in the second, and the header's height changes, so the content
 * under it moves with it rather than jumping. Under reduced motion the forms change at once.
 *
 * A compact header gives the panel more room, which could let a panel that scrolled a little fit
 * whole, go back to the top and open the header again. So while it folds, the panel gets room at its
 * foot, where it needs it, to keep some scroll in the compact form.
 *
 * The header keeps its form while something in it is edited, as a name or an open menu, or while a
 * control in it has the keyboard's focus: a change of form gives the edit to the other form's
 * field, and the edit would lose its text and its selection, or the keyboard its place.
 */
export function InspectorHeader({ title, canCompact, whole, compact }: InspectorHeaderProps) {
  const headerRef = useRef<HTMLElement>(null);
  const backgroundRef = useRef<HTMLDivElement>(null);
  const wholeRef = useRef<HTMLDivElement>(null);
  const compactRef = useRef<HTMLDivElement>(null);
  const [isCompactTarget, setCompactTarget] = useState(false);
  const isCompact = canCompact && isCompactTarget;

  useEffect(() => {
    const header = headerRef.current;
    const background = backgroundRef.current;
    const wholeForm = wholeRef.current;
    const compactForm = compactRef.current;
    const scroller = header?.closest<HTMLElement>("[data-slot=sidebar-content]");
    if (!canCompact || !scroller) return;
    if (!header || !background) return;
    if (!wholeForm || !compactForm) return;

    const layout: { current: HeaderLayout | undefined } = { current: undefined };
    const motion = { progress: 0, target: 0, frame: 0, lastTime: 0 };
    const basePaddingPx = Number.parseFloat(getComputedStyle(scroller).paddingBottom) || 0;

    /** The room the panel needs at its foot, at a share of the fold, so that it keeps some scroll. */
    const findFootRoom = (wholeHeight: number, foldRange: number, fold: number): number => {
      const addedPx =
        (Number.parseFloat(scroller.style.paddingBottom) || basePaddingPx) - basePaddingPx;
      const wholeScrollRange =
        scroller.scrollHeight - addedPx - header.offsetHeight + wholeHeight - scroller.clientHeight;
      return fold * Math.max(0, foldRange + KEPT_SCROLL_PX - wholeScrollRange);
    };

    const drawFold = (fold: number) => {
      const isLayoutStale =
        layout.current?.moves.some(({ wholePart, compactPart }) => {
          const isEitherGone = !wholePart.isConnected || !compactPart.isConnected;
          return isEitherGone;
        }) ?? true;
      if (isLayoutStale) layout.current = readLayout(header, wholeForm, compactForm);
      if (!layout.current) return;
      const { wholeHeight, compactHeight, moves, fadingParts } = layout.current;
      const foldRange = Math.max(1, wholeHeight - compactHeight);
      const shownHeight = wholeHeight - fold * foldRange;
      const footRoomPx = findFootRoom(wholeHeight, foldRange, fold);
      const isPastHalf = fold >= HALF_FOLD;

      header.style.height = `${String(shownHeight)}px`;
      scroller.style.paddingBottom =
        footRoomPx > 0 ? `${String(basePaddingPx + footRoomPx)}px` : "";
      background.style.backgroundColor = `color-mix(in oklab, var(--muted) ${String(fold * 100)}%, var(--sidebar))`;

      const wholeOpacity = 1 - clampToUnit(fold / WHOLE_GONE_AT);
      const wholeRise = fold > 0 ? `translateY(${String(-WHOLE_RISE_PX * fold)}px)` : "";
      fadingParts.forEach((part) => {
        part.style.opacity = String(wholeOpacity);
        part.style.transform = wholeRise;
      });

      // Each moving part is drawn once: the whole form's own until the half, where the two stand on
      // the same place, and the compact form's after it. The one drawn is the live one.
      // Opacity rather than visibility, so the live form's controls keep their place in the
      // order of Tab while a part of them is out of sight.
      compactForm.style.visibility = "visible";
      compactForm.style.opacity = isPastHalf ? "1" : "0";
      const isMoving = fold > 0 && fold < 1;
      moves.forEach(({ wholePart, compactPart, offsetX, offsetY, scaleX, scaleY }) => {
        const shownScaleX = interpolate(scaleX, 1, fold);
        const shownScaleY = interpolate(scaleY, 1, fold);
        const wholeMove = `translate(${String(-offsetX * fold)}px, ${String(-offsetY * fold)}px) scale(${String(shownScaleX / scaleX)}, ${String(shownScaleY / scaleY)})`;
        const compactMove = `translate(${String(offsetX * (1 - fold))}px, ${String(offsetY * (1 - fold))}px) scale(${String(shownScaleX)}, ${String(shownScaleY)})`;
        wholePart.style.opacity = isPastHalf ? "0" : "";
        wholePart.style.transform = isMoving && !isPastHalf ? wholeMove : "";
        compactPart.style.transform = isMoving && isPastHalf ? compactMove : "";
      });

      const readingsShare = clampToUnit((fold - READINGS_FROM) / (1 - READINGS_FROM));
      compactForm.querySelectorAll<HTMLElement>("[data-fold=appear]").forEach((part) => {
        part.style.opacity = String(readingsShare);
        part.style.transform =
          readingsShare < 1
            ? `translateY(${String(READINGS_RISE_PX * (1 - readingsShare))}px)`
            : "";
      });
    };

    /**
     * While the header changes, its parts move under a pointer that stands still, so the hover
     * would come and go: nothing in it takes the pointer, and what only a hover shows stays hidden.
     * Its transitions stop too: a button with `transition-all` animates the visibility it inherits,
     * so the whole form's ⋯ stayed in sight for the rest of the change after the forms changed place.
     */
    const handleChangeStart = () => {
      header.setAttribute("data-changing", "");
      header.style.pointerEvents = "none";
    };
    const handleChangeEnd = () => {
      header.removeAttribute("data-changing");
      header.style.pointerEvents = "";
    };

    const handleFrame = (time: number) => {
      const elapsedMs = motion.lastTime === 0 ? 0 : time - motion.lastTime;
      motion.lastTime = time;
      const direction = motion.target > motion.progress ? 1 : -1;
      const progress = motion.progress + (direction * elapsedMs) / FOLD_DURATION_MS;
      motion.progress =
        direction > 0 ? Math.min(progress, motion.target) : Math.max(progress, motion.target);
      drawFold(easeInOut(motion.progress));
      if (motion.progress === motion.target) {
        motion.frame = 0;
        handleChangeEnd();
        return;
      }
      motion.frame = requestAnimationFrame(handleFrame);
    };

    const moveTo = (target: number) => {
      motion.target = target;
      // The form that a change goes to takes the pointer and the keys from its first frame, so a
      // focus that arrives during the change lands in the form that stays.
      setCompactTarget(target === 1);
      if (prefersReducedMotion()) {
        cancelAnimationFrame(motion.frame);
        motion.frame = 0;
        motion.progress = target;
        drawFold(target);
        handleChangeEnd();
        return;
      }
      if (motion.frame !== 0 || motion.progress === target) return;
      handleChangeStart();
      motion.lastTime = 0;
      motion.frame = requestAnimationFrame(handleFrame);
    };

    const handleScroll = () => {
      if (header.querySelector(HOLDS_THE_FORM)) return;
      if (scroller.scrollTop > FOLDS_AFTER_PX) moveTo(1);
      else if (scroller.scrollTop < 1) moveTo(0);
    };

    const resetLayout = () => {
      layout.current = undefined;
      // A field that takes the focus scrolls in below the whole header, so no form covers it.
      scroller.style.scrollPaddingTop = `${String(wholeForm.offsetHeight)}px`;
      drawFold(easeInOut(motion.progress));
    };

    // The browser keeps what is on screen in place when the header above it changes height, by
    // moving the scroll, which would take a panel that scrolled a little back to the top.
    scroller.style.overflowAnchor = "none";
    const resizeObserver = new ResizeObserver(resetLayout);
    resizeObserver.observe(wholeForm);
    resizeObserver.observe(compactForm);
    // A setting that makes the panel shorter changes the room that it needs at its foot.
    [...scroller.children].forEach((child) => {
      resizeObserver.observe(child);
    });
    scroller.addEventListener("scroll", handleScroll, { passive: true });
    // An edit that ends gives the header the form of the scroll that it held back. When a field goes, the focus lands on its next holder after focusout, so the form waits a frame.
    const settle = { frame: 0 };
    const handleFocusOut = () => {
      cancelAnimationFrame(settle.frame);
      settle.frame = requestAnimationFrame(handleScroll);
    };
    header.addEventListener("focusout", handleFocusOut);
    // A keyboard needs the form to stand still, so a focus that enters during a change ends it.
    const handleFocusIn = () => {
      if (motion.frame === 0) return;
      cancelAnimationFrame(motion.frame);
      motion.frame = 0;
      motion.progress = motion.target;
      drawFold(motion.target);
      handleChangeEnd();
    };
    header.addEventListener("focusin", handleFocusIn);
    resetLayout();
    handleScroll();

    return () => {
      scroller.removeEventListener("scroll", handleScroll);
      header.removeEventListener("focusout", handleFocusOut);
      header.removeEventListener("focusin", handleFocusIn);
      cancelAnimationFrame(settle.frame);
      cancelAnimationFrame(motion.frame);
      handleChangeEnd();
      resizeObserver.disconnect();
      scroller.style.scrollPaddingTop = "";
      scroller.style.paddingBottom = "";
      scroller.style.overflowAnchor = "";
      header.style.height = "";
      background.style.backgroundColor = "";
      compactForm.style.visibility = "";
      compactForm.style.opacity = "";
      if (!layout.current) return;
      const { moves, fadingParts } = layout.current;
      clearMotion([...moves.flatMap(({ wholePart }) => [wholePart]), ...fadingParts]);
    };
  }, [canCompact]);

  return (
    <section
      ref={headerRef}
      aria-label={`${title}, now`}
      data-compact={isCompact ? "" : undefined}
      className="sticky top-0 z-10 overflow-hidden [&[data-changing]_*]:transition-none [&[data-changing]_[data-hover-only]]:invisible"
    >
      <div
        ref={backgroundRef}
        aria-hidden
        data-header-background
        className="absolute inset-0 -z-10 bg-sidebar shadow-[inset_0_-1px_0_var(--color-border)]"
      />
      <div
        ref={wholeRef}
        data-header-form="whole"
        inert={isCompact}
        aria-hidden={isCompact || undefined}
      >
        <LiveHeaderFormContext value={!isCompact}>{whole}</LiveHeaderFormContext>
      </div>
      {canCompact && (
        <div
          ref={compactRef}
          data-header-form="compact"
          inert={!isCompact}
          aria-hidden={!isCompact || undefined}
          className="invisible absolute inset-x-0 top-0"
        >
          <LiveHeaderFormContext value={isCompact}>{compact}</LiveHeaderFormContext>
        </div>
      )}
    </section>
  );
}

/** Words that stand beside the name in the header, cut where the name needs the room. */
export function HeaderQualifier({ text }: HeaderQualifierProps) {
  return (
    <CutText
      text={text}
      isFocusable
      className="max-w-1/3 min-w-0 shrink-0 truncate text-sm text-muted-foreground"
    />
  );
}

/**
 * The header once it is compact: the name, then the status with the two readings at its right,
 * and the bar as a thin lower edge.
 */
export function CompactHeader({ name, actions, status, readings }: CompactHeaderProps) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-4 pt-3 [grid-template-areas:'name_name'_'status_readings'_'bar_bar']">
      <div className="flex items-center gap-2 [grid-area:name]">
        <h2 data-flip="name" className="min-w-0 flex-1 truncate text-base font-semibold">
          {name}
        </h2>
        {actions && (
          <span data-flip="menu" className="flex">
            {actions}
          </span>
        )}
      </div>
      {status}

      <dl data-fold="appear" className="flex h-7 items-center gap-4 pb-0.5 [grid-area:readings]">
        {readings.map((reading) => (
          <div key={reading.label} className="flex items-baseline gap-2">
            <dt className="flex items-baseline gap-1 text-xs text-muted-foreground">
              {reading.label}
              {reading.mark}
            </dt>
            <dd>
              <CompactFigure
                value={reading.value}
                noValueReason={reading.noValueReason}
                isWords={reading.isWords}
                tone={reading.tone}
              />
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function CompactFigure({ value, noValueReason, isWords, tone }: CompactFigureProps) {
  const { figure, unit } = splitFigure(value);
  const spokenFigure = toSpokenFigure(figure);
  if (isWords) return <span className="text-sm text-foreground">{value}</span>;
  if (noValueReason) {
    return (
      <span className="font-mono text-sm">
        <NoValue reason={noValueReason} />
      </span>
    );
  }

  return (
    <span className="whitespace-nowrap">
      <span
        className={cn("font-mono text-sm text-foreground tabular-nums", tone && TEXT_TONE[tone])}
      >
        <SpokenFigure figure={figure} spokenFigure={spokenFigure} />
      </span>
      {unit && <span className="ml-1 text-xs text-muted-foreground-subtle">{unit}</span>}
    </span>
  );
}
