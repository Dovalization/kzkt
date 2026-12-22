"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Separator } from "@/components/ui/separator";

import { NoValue, Reading } from "./reading";

import type { HeaderReading } from "./node-readings";
import type { ReactNode } from "react";

interface NodeHeaderProps {
  title: string;
  /** The name as a control, in place of the title. */
  name?: ReactNode;
  /** The same, in the compact header. */
  compactName?: ReactNode;
  /** A control at the right end of the name's line, as the node's ⋯ menu. */
  actions?: ReactNode;
  /** A tag after the subtitle, as the mark of a guessed component. */
  subtitleTag?: ReactNode;
  subtitle: string;
  /** The health card: the status, the headroom and what a stop takes with it. */
  card?: ReactNode;
  /** The card in the compact header. */
  compactCard?: ReactNode;
  readings: readonly HeaderReading[];
  /** The three readings that stay when the header is compact. */
  compactReadings: readonly HeaderReading[];
}

interface CompactFigureProps {
  value: string;
  noValueReason: string | undefined;
}

/** Past this scroll the header is compact. */
const COMPACT_AFTER_PX = 24;
/** Back under this, it is whole again. The 4 px gap stops it flickering at the edge. */
const WHOLE_BELOW_PX = 20;
/** The height of the compact header, which a panel too short to scroll past it must not enter. */
const COMPACT_HEIGHT_PX = 130;
const DURATION_MS = 180;
const EASING = "cubic-bezier(0.2, 0, 0, 1)";

const FIGURE_AND_UNIT = /^([<>]?[\d.,]+[kM]?%?)\s*(.*)$/;

export const splitFigure = (value: string): { figure: string; unit: string } => {
  const match = FIGURE_AND_UNIT.exec(value);
  return { figure: match?.[1] ?? value, unit: match?.[2] ?? "" };
};

const prefersReducedMotion = (): boolean =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const canAnimate = (element: Element): element is HTMLElement =>
  element instanceof HTMLElement && typeof element.animate === "function";

/**
 * The top of a node's inspector: its name, its status and its readings, pinned while the form under
 * it scrolls.
 *
 * Past a short scroll the header turns compact: the kind and all but three readings fold away, and
 * the card becomes its compact form under the name. The layout changes once, and FLIP plays the
 * change, so only transform moves. Under reduced motion it changes at once.
 */
export function NodeHeader({
  title,
  name,
  compactName,
  actions,
  subtitle,
  subtitleTag,
  card,
  compactCard,
  readings,
  compactReadings,
}: NodeHeaderProps) {
  const headerRef = useRef<HTMLElement>(null);
  const firstRects = useRef<Map<string, DOMRect> | null>(null);
  const firstHeight = useRef(0);
  const isCompactRef = useRef(false);
  const [isCompact, setCompact] = useState(false);
  // Before a solve there is nothing to keep in view, so there is nothing to fold.
  const hasReadings = readings.length > 0;

  useEffect(() => {
    const header = headerRef.current;
    const scroller = header?.closest<HTMLElement>("[data-slot=sidebar-content]");
    if (!hasReadings) return;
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
      const scrolled = scroller.scrollTop;
      const wasCompact = isCompactRef.current;
      // A panel that cannot stay scrolled once the header shrinks would bounce between the two.
      const roomAfterShrinking =
        scroller.scrollHeight - scroller.clientHeight - (header.offsetHeight - COMPACT_HEIGHT_PX);
      const next = wasCompact
        ? scrolled >= WHOLE_BELOW_PX
        : scrolled > COMPACT_AFTER_PX && roomAfterShrinking > COMPACT_AFTER_PX;
      if (next === wasCompact) return;

      recordFirst();
      isCompactRef.current = next;
      setCompact(next);
    };

    const resizeObserver = new ResizeObserver(() => {
      scroller.style.scrollPaddingTop = `${String(header.offsetHeight)}px`;
    });
    resizeObserver.observe(header);
    // The browser would keep the content in view as the header shrinks, which scrolls it back to
    // the top and undoes the change.
    scroller.style.overflowAnchor = "none";
    scroller.addEventListener("scroll", syncCompactness, { passive: true });
    syncCompactness();

    return () => {
      scroller.removeEventListener("scroll", syncCompactness);
      resizeObserver.disconnect();
      scroller.style.scrollPaddingTop = "";
      scroller.style.overflowAnchor = "";
    };
  }, [hasReadings]);

  useLayoutEffect(() => {
    const header = headerRef.current;
    const first = firstRects.current;
    firstRects.current = null;
    if (!header || !first) return;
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
        className="absolute inset-0 -z-10 origin-top bg-sidebar shadow-[0_1px_0_var(--color-border)]"
      />

      {isCompact ? (
        <div className="flex flex-col gap-2 px-4 pt-3 pb-2.5">
          <div className="flex items-center gap-2">
            <h2 data-flip="name" className="min-w-0 flex-1 truncate text-base font-semibold">
              {compactName ?? title}
            </h2>
            {actions}
          </div>
          {compactCard}

          <dl className="grid grid-cols-3 gap-x-3">
            {compactReadings.map((reading) => (
              <div key={reading.label} className="flex min-w-0 flex-col">
                <dt className="flex items-baseline gap-1 text-xs text-muted-foreground">
                  {reading.label}
                  {reading.mark}
                </dt>
                <dd>
                  <CompactFigure value={reading.value} noValueReason={reading.noValueReason} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-1 p-4">
            <div className="flex items-center gap-2">
              <h2 data-flip="name" className="min-w-0 flex-1 text-xl font-semibold">
                {name ?? title}
              </h2>
              {actions}
            </div>
            <div className="flex items-center gap-2">
              <p className="text-sm text-muted-foreground">{subtitle}</p>
              {subtitleTag}
            </div>
          </div>
          {hasReadings && <Separator />}
          {hasReadings && (
            <div className="flex flex-col gap-1 p-4">
              {card && <div className="mb-2">{card}</div>}
              {readings.map((reading) => (
                <div key={reading.label} className="flex flex-col gap-1">
                  <Reading
                    label={reading.label}
                    value={reading.value}
                    noValueReason={reading.noValueReason}
                    mark={reading.mark}
                    info={reading.info}
                  />
                  {reading.note && (
                    <p className="text-xs text-muted-foreground-subtle">{reading.note}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function CompactFigure({ value, noValueReason }: CompactFigureProps) {
  const { figure, unit } = splitFigure(value);
  if (noValueReason) {
    return (
      <span className="font-mono text-sm">
        <NoValue reason={noValueReason} />
      </span>
    );
  }

  return (
    <span className="whitespace-nowrap">
      <span className="font-mono text-sm text-foreground tabular-nums">{figure}</span>
      {unit && <span className="ml-1 text-xs text-muted-foreground-subtle">{unit}</span>}
    </span>
  );
}
