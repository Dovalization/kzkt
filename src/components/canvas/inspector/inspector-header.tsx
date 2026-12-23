"use client";

import { createContext, type ReactNode, useEffect, useRef, useState } from "react";

import { TEXT_TONE, type Tone } from "@/shared/lib/colours";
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

/** Past this share of the fold, the compact form is the one that takes the pointer and the keys. */
const HALF_FOLD = 0.5;
/** The whole form is gone at this share of the fold, and the two readings start to show here. */
const WHOLE_GONE_AT = 1 / 2.2;
const READINGS_FROM = 0.55;
/** How far the whole form rises as it fades, and the readings as they show. */
const WHOLE_RISE_PX = 34;
const READINGS_RISE_PX = 14;

const FIGURE_AND_UNIT = /^([<>]?[\d.,]+[kM]?%?)\s*(.*)$/;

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

const getFontSize = (element: Element): number =>
  Number.parseFloat(getComputedStyle(element).fontSize);

/** The children of an element that hold no moving part, and the same inside those that do. */
const findFadingParts = (element: Element): HTMLElement[] =>
  [...element.children].flatMap((child): HTMLElement[] => {
    if (!(child instanceof HTMLElement) || child.dataset.flip !== undefined) return [];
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
 * The header folds as far as the panel scrolls, with no time and no threshold: its lower edge stays
 * on the content under it, so nothing jumps. The parts that both forms have move from one place to
 * the other, the rest of the whole form fades in the first half, and the two readings of the
 * compact form show in the second. Under reduced motion it still follows the scroll, and the forms
 * change at the half without a fade.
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
  const [isFoldedPastHalf, setFoldedPastHalf] = useState(false);
  const isCompact = canCompact && isFoldedPastHalf;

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

    const drawFold = () => {
      if (header.querySelector(HOLDS_THE_FORM)) return;
      const isLayoutStale =
        layout.current?.moves.some(({ wholePart, compactPart }) => {
          const isEitherGone = !wholePart.isConnected || !compactPart.isConnected;
          return isEitherGone;
        }) ?? true;
      if (isLayoutStale) layout.current = readLayout(header, wholeForm, compactForm);
      if (!layout.current) return;
      const { wholeHeight, compactHeight, moves, fadingParts } = layout.current;
      const foldRange = Math.max(1, wholeHeight - compactHeight);
      const fold = clampToUnit(scroller.scrollTop / foldRange);
      const shownHeight = wholeHeight - fold * foldRange;
      const isReduced = prefersReducedMotion();
      const isPastHalf = fold >= HALF_FOLD;

      header.style.clipPath = `inset(0 0 ${String(wholeHeight - shownHeight - 1)}px 0)`;
      background.style.height = `${String(shownHeight)}px`;
      background.style.backgroundColor = `color-mix(in oklab, var(--muted) ${String(fold * 100)}%, var(--sidebar))`;

      const fadedWholeOpacity = 1 - clampToUnit(fold / WHOLE_GONE_AT);
      const steppedWholeOpacity = isPastHalf ? 0 : 1;
      const wholeOpacity = isReduced ? steppedWholeOpacity : fadedWholeOpacity;
      const wholeRise = isReduced ? "" : `translateY(${String(-WHOLE_RISE_PX * fold)}px)`;
      fadingParts.forEach((part) => {
        part.style.opacity = String(wholeOpacity);
        part.style.transform = wholeRise;
      });

      // Each moving part is drawn once: the whole form's own until the half, where the two stand on
      // the same place, and the compact form's after it. The one drawn is the live one.
      compactForm.style.visibility = isPastHalf ? "visible" : "hidden";
      const isMoving = !isReduced && fold > 0;
      moves.forEach(({ wholePart, compactPart, offsetX, offsetY, scaleX, scaleY }) => {
        const shownScaleX = interpolate(scaleX, 1, fold);
        const shownScaleY = interpolate(scaleY, 1, fold);
        const wholeMove = `translate(${String(-offsetX * fold)}px, ${String(-offsetY * fold)}px) scale(${String(shownScaleX / scaleX)}, ${String(shownScaleY / scaleY)})`;
        const compactMove = `translate(${String(offsetX * (1 - fold))}px, ${String(offsetY * (1 - fold))}px) scale(${String(shownScaleX)}, ${String(shownScaleY)})`;
        wholePart.style.visibility = isPastHalf ? "hidden" : "";
        wholePart.style.transform = isMoving && !isPastHalf ? wholeMove : "";
        compactPart.style.transform = isMoving && isPastHalf ? compactMove : "";
      });

      const fadedReadingsShare = clampToUnit((fold - READINGS_FROM) / (1 - READINGS_FROM));
      const steppedReadingsShare = isPastHalf ? 1 : 0;
      const readingsShare = isReduced ? steppedReadingsShare : fadedReadingsShare;
      compactForm.querySelectorAll<HTMLElement>("[data-fold=appear]").forEach((part) => {
        part.style.opacity = String(readingsShare);
        part.style.transform = isReduced
          ? ""
          : `translateY(${String(READINGS_RISE_PX * (1 - readingsShare))}px)`;
      });

      setFoldedPastHalf(isPastHalf);
    };

    const resetLayout = () => {
      layout.current = undefined;
      // A field that takes the focus scrolls in below the whole header, so no form covers it.
      scroller.style.scrollPaddingTop = `${String(wholeForm.offsetHeight)}px`;
      drawFold();
    };

    const resizeObserver = new ResizeObserver(resetLayout);
    resizeObserver.observe(wholeForm);
    resizeObserver.observe(compactForm);
    scroller.addEventListener("scroll", drawFold, { passive: true });
    // An edit that ends gives the header the form of the scroll that it held back. When a field goes, the focus lands on its next holder after focusout, so the form waits a frame.
    const settle = { frame: 0 };
    const drawWhenTheFocusSettles = () => {
      cancelAnimationFrame(settle.frame);
      settle.frame = requestAnimationFrame(drawFold);
    };
    header.addEventListener("focusout", drawWhenTheFocusSettles);
    resetLayout();

    return () => {
      scroller.removeEventListener("scroll", drawFold);
      header.removeEventListener("focusout", drawWhenTheFocusSettles);
      cancelAnimationFrame(settle.frame);
      resizeObserver.disconnect();
      scroller.style.scrollPaddingTop = "";
      header.style.clipPath = "";
      background.style.height = "";
      background.style.backgroundColor = "";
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
      className="sticky top-0 z-10"
    >
      <div
        ref={backgroundRef}
        aria-hidden
        data-header-background
        className="absolute inset-x-0 top-0 -z-10 h-full bg-sidebar shadow-[0_1px_0_var(--color-border)]"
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
        {figure}
      </span>
      {unit && <span className="ml-1 text-xs text-muted-foreground-subtle">{unit}</span>}
    </span>
  );
}
