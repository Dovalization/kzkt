"use client";

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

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

/** Past this scroll the header is compact. */
const COMPACT_AFTER_PX = 24;
/** Back under this, it is whole again. The 4 px gap stops it flickering at the edge. */
const WHOLE_BELOW_PX = 20;
const DURATION_MS = 180;
const EASING = "cubic-bezier(0.2, 0, 0, 1)";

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

const canAnimate = (element: Element): element is HTMLElement =>
  element instanceof HTMLElement && typeof element.animate === "function";

/**
 * The top of an inspector: a name, a status and the readings, pinned while the form under it
 * scrolls.
 *
 * Past a short scroll the header turns compact. The layout changes once, and FLIP plays the change,
 * so only transform moves. Under reduced motion it changes at once.
 *
 * The header keeps its form while something in it is edited, as a name or an open menu, or while a
 * control in it has the keyboard's focus: a change of form draws the field again, and the edit
 * would lose its text and its selection, or the keyboard its place.
 */
export function InspectorHeader({ title, canCompact, whole, compact }: InspectorHeaderProps) {
  const headerRef = useRef<HTMLElement>(null);
  const firstRects = useRef<Map<string, DOMRect> | null>(null);
  const firstHeight = useRef(0);
  const isCompactRef = useRef(false);
  const [isCompact, setCompact] = useState(false);
  // Measured each time the compact form is drawn. Until then, the first compact form checks itself.
  const compactHeight = useRef<number | undefined>(undefined);
  const scrollBeforeTheTry = useRef<number | undefined>(undefined);

  useEffect(() => {
    const header = headerRef.current;
    const scroller = header?.closest<HTMLElement>("[data-slot=sidebar-content]");
    if (!canCompact) return;
    if (!header || !scroller) return;

    const recordFirst = () => {
      firstHeight.current = header.offsetHeight;
      firstRects.current = new Map(
        [...header.querySelectorAll<HTMLElement>("[data-flip]")].map((element) => [
          element.dataset.flip ?? "",
          element.getBoundingClientRect(),
        ]),
      );
    };

    const syncCompactness = () => {
      if (header.querySelector(HOLDS_THE_FORM)) return;
      const scrolled = scroller.scrollTop;
      const wasCompact = isCompactRef.current;
      // A panel that cannot stay scrolled once the header shrinks would bounce between the two.
      const shrink = header.offsetHeight - (compactHeight.current ?? header.offsetHeight);
      const roomAfterShrinking = scroller.scrollHeight - scroller.clientHeight - shrink;
      const next = wasCompact
        ? scrolled >= WHOLE_BELOW_PX
        : scrolled > COMPACT_AFTER_PX && roomAfterShrinking > COMPACT_AFTER_PX;
      if (next === wasCompact) return;

      recordFirst();
      if (next && compactHeight.current === undefined) scrollBeforeTheTry.current = scrolled;
      isCompactRef.current = next;
      setCompact(next);
    };

    const resizeObserver = new ResizeObserver(() => {
      scroller.style.scrollPaddingTop = `${String(header.offsetHeight)}px`;
      if (isCompactRef.current) compactHeight.current = header.offsetHeight;
    });
    resizeObserver.observe(header);
    // The browser would keep the content in view as the header shrinks, which scrolls it back to
    // the top and undoes the change.
    scroller.style.overflowAnchor = "none";
    scroller.addEventListener("scroll", syncCompactness, { passive: true });
    // An edit that ends gives the header the form of the scroll that it held back. When a field goes, the focus lands on its next holder after focusout, so the form waits a frame.
    const settle = { frame: 0 };
    const syncWhenTheFocusSettles = () => {
      cancelAnimationFrame(settle.frame);
      settle.frame = requestAnimationFrame(syncCompactness);
    };
    header.addEventListener("focusout", syncWhenTheFocusSettles);
    syncCompactness();

    return () => {
      scroller.removeEventListener("scroll", syncCompactness);
      header.removeEventListener("focusout", syncWhenTheFocusSettles);
      cancelAnimationFrame(settle.frame);
      resizeObserver.disconnect();
      scroller.style.scrollPaddingTop = "";
      scroller.style.overflowAnchor = "";
    };
  }, [canCompact]);

  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const scroller = header.closest<HTMLElement>("[data-slot=sidebar-content]");
    const scrollToRestore = scrollBeforeTheTry.current;
    scrollBeforeTheTry.current = undefined;

    // The first compact form is measured before it is painted. Where the panel cannot stay scrolled
    // under it, the header is whole again before anything is drawn, and the scroll is as it was.
    if (isCompact) compactHeight.current = header.offsetHeight;
    const room = scroller ? scroller.scrollHeight - scroller.clientHeight : 0;
    const cannotStayCompact =
      isCompact && scrollToRestore !== undefined && room <= COMPACT_AFTER_PX;
    if (cannotStayCompact) {
      firstRects.current = null;
      isCompactRef.current = false;
      scrollBeforeTheTry.current = scrollToRestore;
      setCompact(false);
      return;
    }
    const isBackFromTheTry = !isCompact && scrollToRestore !== undefined;
    if (isBackFromTheTry) {
      firstRects.current = null;
      if (scroller) scroller.scrollTop = scrollToRestore;
      return;
    }

    const first = firstRects.current;
    firstRects.current = null;
    if (!first) return;
    if (prefersReducedMotion()) return;

    const timing = { duration: DURATION_MS, easing: EASING };
    header.querySelectorAll<HTMLElement>("[data-flip]").forEach((element) => {
      const before = first.get(element.dataset.flip ?? "");
      if (!before || !canAnimate(element)) return;
      const after = element.getBoundingClientRect();
      const dx = before.left - after.left;
      const dy = before.top - after.top;
      if (dx === 0 && dy === 0) return;
      element.animate(
        [{ transform: `translate(${String(dx)}px, ${String(dy)}px)` }, { transform: "none" }],
        timing,
      );
    });

    const height = header.offsetHeight;
    const shift = firstHeight.current - height;
    const heightRatio = height === 0 ? 1 : firstHeight.current / height;
    const background = header.querySelector("[data-header-background]");
    if (background && canAnimate(background)) {
      background.animate(
        [{ transform: `scaleY(${String(heightRatio)})` }, { transform: "none" }],
        timing,
      );
    }
    // What follows the header glides to its new place instead of jumping there.
    const following = header.nextElementSibling;
    if (following && canAnimate(following)) {
      following.animate(
        [{ transform: `translateY(${String(shift)}px)` }, { transform: "none" }],
        timing,
      );
    }
  }, [isCompact]);

  return (
    <section
      ref={headerRef}
      aria-label={`${title}, now`}
      data-compact={isCompact ? "" : undefined}
      className="sticky top-0 z-10"
    >
      <div
        aria-hidden
        data-header-background
        className={cn(
          "absolute inset-0 -z-10 origin-top shadow-[0_1px_0_var(--color-border)]",
          isCompact ? "bg-muted" : "bg-sidebar",
        )}
      />
      {isCompact ? compact : whole}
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
        {actions}
      </div>
      {status}

      <dl className="flex h-7 items-center gap-4 pb-0.5 [grid-area:readings]">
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
