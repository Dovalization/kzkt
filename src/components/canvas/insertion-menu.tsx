"use client";

import { useEffect, useRef, useState } from "react";

import type { Archetype, ComponentDef } from "@/registry/component";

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

interface InsertionMenuProps {
  components: ComponentDef[];
  /** The dragged port's `accepts`, if it declared any. */
  accepts: readonly Archetype[] | undefined;
  /** Board-relative, where the drag was released. */
  at: { x: number; y: number };
  onChoose: (component: ComponentDef) => void;
  onDismiss: () => void;
}

export function InsertionMenu({
  components,
  accepts,
  at,
  onChoose,
  onDismiss,
}: InsertionMenuProps) {
  const [showAll, setShowAll] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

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

  const isSuggested = (component: ComponentDef) => accepts?.includes(component.archetype) ?? false;
  const suggested = components.filter(isSuggested);
  const rest = components.filter((component) => !isSuggested(component));
  // A port with no `accepts`, or one whose suggestions matched nothing, has no
  // ranking to show — so it lists everything rather than an empty menu with a
  // "show all" underneath it.
  const listed = showAll || suggested.length === 0 ? [...suggested, ...rest] : suggested;
  // Only worth offering when it would reveal something: a port with no
  // `accepts` already lists everything, and so does one that accepts them all.
  const canShowMore = !showAll && suggested.length > 0 && rest.length > 0;

  return (
    <div
      ref={containerRef}
      className="absolute z-10 w-60 overflow-hidden rounded-md border border-border bg-card shadow-lg"
      style={{ left: at.x, top: at.y }}
    >
      <ul className="flex max-h-72 flex-col overflow-y-auto py-1">
        {listed.map((component) => (
          <li key={component.id}>
            <button
              type="button"
              className="flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-accent"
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
          className="w-full border-t border-border px-3 py-2 text-left text-sm text-muted-foreground hover:bg-accent"
          onClick={() => setShowAll(true)}
        >
          Show all
        </button>
      )}
    </div>
  );
}
