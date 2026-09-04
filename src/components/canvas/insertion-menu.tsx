"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { ChevronDown } from "lucide-react";

import type { Archetype, ComponentDefinition } from "kzkt/registry/component";

/**
 * What to add, after an edge is dragged onto empty board.
 *
 * `accepts` RANKS, it never forbids. The listed archetypes sort to the top and
 * everything else is one click away under "show all" — because hard-blocking a
 * connection is a gate, and gates contradict the always-simulable principle.
 * Wiring a cache straight to a load balancer should be possible, and then a
 * rule should say it is odd. Guidance beats prohibition, and it is more honest:
 * the tool's opinion about what connects to what is an opinion.
 */

/** Breathing room between the menu and the board's edges. */
const GUTTER = 8;

/**
 * Enough for two entries. Below this the menu is unusable anyway, so it stops
 * shrinking and lets the board clip it rather than collapsing to a sliver.
 */
const MIN_HEIGHT = 120;

interface Placement {
  left: number;
  top: number;
  maxHeight: number;
}

interface InsertionMenuProps {
  components: ComponentDefinition[];
  /** The dragged port's `accepts`, if it declared any. */
  accepts: readonly Archetype[] | undefined;
  /**
   * How often each component has been inserted from an archetype like this one,
   * in this browser. Absent where the source node does not resolve.
   */
  usedHere: ReadonlyMap<string, number> | undefined;
  /** Board-relative, where the drag was released. */
  at: { x: number; y: number };
  onChoose: (component: ComponentDefinition) => void;
  onDismiss: () => void;
}

export function InsertionMenu({
  components,
  accepts,
  usedHere,
  at,
  onChoose,
  onDismiss,
}: InsertionMenuProps) {
  const [showAll, setShowAll] = useState(false);
  const [placement, setPlacement] = useState<Placement>();
  const containerRef = useRef<HTMLDivElement>(null);

  /**
   * Keep the menu inside the board.
   *
   * `.board` is `position: relative` with `overflow: hidden`, so it is both
   * what `absolute` resolves against and what CLIPS this — a drop near the
   * bottom edge put half the list where nothing could reach it, and the list
   * scrolled just far enough to look like it was working. Nothing overlapped
   * the timeline; the menu simply stopped at the board's own edge.
   *
   * Measured rather than guessed, because the height depends on how many
   * components the port ranked and on whether "show all" has been pressed. The
   * constraint is cleared before measuring for that second reason: once a
   * `maxHeight` is on the element, its `offsetHeight` reports the constraint
   * back rather than what the content wants, so expanding the list would
   * measure the size it was already limited to.
   */
  useLayoutEffect(() => {
    const menu = containerRef.current;
    const board = menu?.offsetParent;
    if (!menu || !(board instanceof HTMLElement)) return;

    menu.style.maxHeight = "";
    const wanted = menu.offsetHeight;

    const roomBelow = board.clientHeight - at.y - GUTTER;
    const roomAbove = at.y - GUTTER;
    // Below is where a menu belongs, so it only flips when that is both too
    // small AND the worse of the two — otherwise a short list near the bottom
    // would jump above the pointer for no visible reason.
    const shouldDropDown = wanted <= roomBelow || roomBelow >= roomAbove;
    const maxHeight = Math.max(
      MIN_HEIGHT,
      Math.min(wanted, shouldDropDown ? roomBelow : roomAbove),
    );

    setPlacement({
      left: Math.max(GUTTER, Math.min(at.x, board.clientWidth - menu.offsetWidth - GUTTER)),
      top: Math.max(GUTTER, shouldDropDown ? at.y : at.y - maxHeight),
      maxHeight,
    });
  }, [at.x, at.y, showAll]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (containerRef.current?.contains(event.target as Node)) return;
      onDismiss();
    };

    window.addEventListener("keydown", onKeyDown);
    // Capture, because the board stops propagation of its own pointer events.
    window.addEventListener("pointerdown", onPointerDown, true);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [onDismiss]);

  /**
   * What you have actually reached for here, above what the registry suggests.
   *
   * `accepts` is the registry's opinion about what connects to what: a good
   * default, and a fixed one. A count of your own insertions from this
   * archetype is better the moment there is one, because it is about you rather
   * than about the catalogue — and it is empty on a first run, which is exactly
   * when `accepts` is the only thing worth having.
   *
   * It RANKS and never filters, so invariant 7 holds as it always did:
   * everything stays reachable and "show all" still reveals the rest.
   */
  const usedCount = (component: ComponentDefinition) => usedHere?.get(component.id) ?? 0;
  const isUsed = (component: ComponentDefinition) => usedCount(component) > 0;
  const used = components.filter(isUsed).sort((left, right) => usedCount(right) - usedCount(left));

  const isSuggested = (component: ComponentDefinition) =>
    accepts?.includes(component.archetype) ?? false;
  // Used components are lifted OUT of both lists rather than left to appear
  // twice: a menu listing one component in two places has told somebody there
  // are two of them.
  const suggested = components.filter((each) => isSuggested(each) && !isUsed(each));
  const rest = components.filter((each) => !isSuggested(each) && !isUsed(each));
  // A port with no `accepts`, or one whose suggestions matched nothing, has no
  // ranking to show — so it lists everything rather than an empty menu with a
  // "show all" underneath it.
  const listed =
    showAll || suggested.length + used.length === 0
      ? [...used, ...suggested, ...rest]
      : [...used, ...suggested];
  // Only worth offering when it would reveal something: a port with no
  // `accepts` already lists everything, and so does one that accepts them all.
  const canShowMore = !showAll && suggested.length + used.length > 0 && rest.length > 0;

  return (
    <div
      ref={containerRef}
      className="absolute z-10 flex w-60 flex-col overflow-hidden rounded-lg bg-card shadow-md ring-1 ring-foreground/10"
      style={
        placement
          ? { left: placement.left, top: placement.top, maxHeight: placement.maxHeight }
          : // The measuring pass: laid out so it can be measured, hidden so the
            // uncorrected position is never a frame anybody sees.
            { left: at.x, top: at.y, visibility: "hidden" }
      }
    >
      {listed.length === 0 && (
        <p className="px-3 py-6 text-sm leading-relaxed text-muted-foreground">
          Nothing matches. Every component is available from the board&rsquo;s own menu.
        </p>
      )}

      <ul className="flex min-h-0 flex-col overflow-y-auto py-1">
        {listed.map((component) => (
          <li key={component.id}>
            <button
              type="button"
              className="flex w-full flex-col gap-0.5 px-3 py-2 text-left transition-colors outline-none hover:bg-accent focus-ring focus-visible:ring-inset"
              onClick={() => onChoose(component)}
            >
              <span className="text-base">{component.name}</span>
              <span className="text-sm text-muted-foreground">{component.category}</span>
            </button>
          </li>
        ))}
      </ul>

      {canShowMore && (
        <button
          type="button"
          className="w-full border-t border-border px-3 py-2 text-left text-sm text-muted-foreground transition-colors outline-none hover:bg-accent focus-ring focus-visible:ring-inset"
          onClick={() => setShowAll(true)}
        >
          <ChevronDown aria-hidden className="mr-1.5 inline size-3 align-[-1px]" />
          Show all
        </button>
      )}
    </div>
  );
}
