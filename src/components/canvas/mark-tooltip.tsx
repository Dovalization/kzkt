"use client";

import { type RefObject } from "react";

import { Tooltip, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import { consequenceMarksFor } from "@/engine/node-figures";
import { CLIENT_REGISTRY as REGISTRY } from "@/lib/registry";

import { useInteraction } from "./interaction-provider";
import { useSolution, useSolvedScene } from "./solution-provider";

interface MarkTooltipProps {
  /**
   * The board's host, for turning a host-relative rect into a client one.
   *
   * The positioner portals to the body and works in client coordinates, while everything
   * the canvas measures is relative to its own host — so one of the two has to convert, and
   * doing it here keeps `localPoint` the single definition of the board's coordinates.
   *
   * The REF rather than the element, because reading `.current` during render is what
   * `react-hooks/refs` forbids and it is right to: the value is not needed to render, only
   * to measure. `getBoundingClientRect` below runs when the positioner measures.
   */
  hostRef: RefObject<HTMLElement | null>;
}

/**
 * What a mark under a card means, on hover.
 *
 * The marks in the consequence band carry no label — that is the whole reason they fit,
 * and it is why the fault figures could leave the card body. Without this they are a rebus.
 *
 * ── Why HTML is allowed here ─────────────────────────────────
 *
 * `CLAUDE.md` says shadcn chrome is "not over the canvas", and an HTML overlay of per-node
 * controls was built and deleted for a measured reason: anything anchored to a WORLD
 * position has to re-render on every camera change, so panning re-rendered N React subtrees
 * per `pointermove` while the board itself was only redrawing a dirty set.
 *
 * This is a different shape and does not reopen that. It is ONE element, not N. It is
 * anchored to a SCREEN rect captured when the pointer entered the mark, so it holds no
 * camera dependency — `disableAnchorTracking` says so to the positioner. It exists only
 * while hovering, and `viewport-controls` clears hover the moment a gesture begins, so it
 * is never on screen while the camera moves. And `sameHovered` ignores the pointer
 * position, so the state driving it changes once per mark entered rather than at pointer
 * rate.
 *
 * ── Why the shadcn primitive and not a positioned div ────────
 *
 * It was a hand-rolled `absolute` div first, and it worked. This is better for what it does
 * NOT contain: collision handling near the edges of the viewport, an arrow that reorients
 * with the flip, the `role` and the animation states — all of which Base UI's positioner
 * already has, and none of which is interesting to write twice.
 *
 * There is no DOM element to attach it to, because the mark is drawn in Pixi. A VIRTUAL
 * anchor is the supported answer: `Positioner.anchor` takes anything with a
 * `getBoundingClientRect`, so a zero-size rect at the pointer positions the popup exactly
 * as a real element would.
 */
export function MarkTooltip({ hostRef }: MarkTooltipProps) {
  const hovered = useInteraction((state) => state.hovered);
  const solution = useSolution();
  const scene = useSolvedScene();

  if (hovered?.kind !== "mark") return null;

  const node = scene.nodes.find((each) => each.id === hovered.id);
  const state = solution.nodes[hovered.id];
  const archetype = node ? REGISTRY.get(node.component)?.archetype : undefined;
  const mark = consequenceMarksFor(state, archetype)[hovered.index];

  // The band is packed, so an index that resolved a moment ago can resolve to nothing now —
  // a node recovering between the hover and this render drops the mark out from under it.
  // Nothing, rather than a stale reading.
  if (!mark) return null;

  /*
   * The mark's own box, shifted from host coordinates into client ones.
   *
   * Built inline rather than memoised: this component re-renders only when the hovered mark
   * changes, which is exactly when the positioner SHOULD measure again. A `useMemo` here
   * bought nothing and had to sit above the guards, which meant testing its result during
   * render — and `react-hooks/refs` reads a value derived from a ref-reading closure as a
   * ref, correctly enough that arguing with it is not worth a disable comment.
   */
  const { screen } = hovered;
  const anchor = {
    getBoundingClientRect: () => {
      const bounds = hostRef.current?.getBoundingClientRect();

      return new DOMRect(
        (bounds?.left ?? 0) + screen.minX,
        (bounds?.top ?? 0) + screen.minY,
        screen.maxX - screen.minX,
        screen.maxY - screen.minY,
      );
    },
  };

  return (
    <TooltipProvider>
      <Tooltip open>
        <TooltipContent
          anchor={anchor}
          disableAnchorTracking
          // Below, because the band is already below the card: above would cover the very
          // node the mark belongs to. Centred on the disc, which is what anchoring to the
          // mark's rect rather than the pointer's position buys.
          side="bottom"
          sideOffset={8}
          align="center"
          className="w-64 max-w-none flex-col items-start gap-1 px-3 py-2"
        >
          <span className="flex w-full items-baseline gap-2">
            <span className="font-semibold">{mark.label}</span>
            {mark.value !== undefined && (
              <span className="ml-auto font-mono tabular-nums">{mark.value}</span>
            )}
          </span>
          <span className="text-xs leading-snug opacity-80">{mark.description}</span>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
