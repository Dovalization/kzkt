"use client";

import { type RefObject } from "react";

import {
  CircleAlert,
  CircleDashed,
  Hourglass,
  Layers,
  PowerOff,
  TrendingDown,
  TriangleAlert,
} from "lucide-react";

import { Tooltip, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import { statusBadgesFor } from "@/engine/node-figures";
import { CLIENT_REGISTRY as REGISTRY } from "@/lib/registry";
import { statusBadgeColourFor, toCssColour } from "@/render/palette";

import { useInteraction } from "./interaction-provider";
import { useSolution, useSolvedScene } from "./solution-provider";

interface StatusBadgeTooltipProps {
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
 * What a badge under a card means, on hover.
 *
 * The badges carry no label — that is the whole reason they fit,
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
 * anchored to a SCREEN rect captured when the pointer entered the badge, so it holds no
 * camera dependency — `disableAnchorTracking` says so to the positioner. It exists only
 * while hovering, and `viewport-controls` clears hover the moment a gesture begins, so it
 * is never on screen while the camera moves. And `sameHovered` ignores the pointer
 * position, so the state driving it changes once per badge entered rather than at pointer
 * rate.
 *
 * ── Why the shadcn primitive and not a positioned div ────────
 *
 * It was a hand-rolled `absolute` div first, and it worked. This is better for what it does
 * NOT contain: collision handling near the edges of the viewport, an arrow that reorients
 * with the flip, the `role` and the animation states — all of which Base UI's positioner
 * already has, and none of which is interesting to write twice.
 *
 * There is no DOM element to attach it to, because the badge is drawn in Pixi. A VIRTUAL
 * anchor is the supported answer: `Positioner.anchor` takes anything with a
 * `getBoundingClientRect`, so a zero-size rect at the pointer positions the popup exactly
 * as a real element would.
 */
export function StatusBadgeTooltip({ hostRef }: StatusBadgeTooltipProps) {
  const hovered = useInteraction((state) => state.hovered);
  const solution = useSolution();
  const scene = useSolvedScene();

  if (hovered?.kind !== "badge") return null;

  const node = scene.nodes.find((each) => each.id === hovered.id);
  const state = solution.nodes[hovered.id];
  const archetype = node ? REGISTRY.get(node.component)?.archetype : undefined;
  const badge = statusBadgesFor(state, archetype)[hovered.index];

  // The band is packed, so an index that resolved a moment ago can resolve to nothing now —
  // a node recovering between the hover and this render drops the badge out from under it.
  // Nothing, rather than a stale reading.
  if (!badge) return null;

  /*
   * The badge's own box, shifted from host coordinates into client ones.
   *
   * Built inline rather than memoised: this component re-renders only when the hovered badge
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

  const colour = toCssColour(statusBadgeColourFor(badge));
  const Icon =
    BADGE_ICON[badge.status && !badge.failing ? badge.status : badge.label] ?? CircleAlert;

  return (
    <TooltipProvider>
      <Tooltip open>
        <TooltipContent
          anchor={anchor}
          disableAnchorTracking
          // Below, because the row is already below the card: above would cover the very node
          // the badge belongs to. Centred on the disc, which is what anchoring to the badge's
          // rect rather than the pointer's position buys.
          side="bottom"
          sideOffset={8}
          align="center"
          /*
           * The board's own dark surface, not the inverted light chip the primitive defaults
           * to. A tooltip explaining a badge ON the canvas should look like it belongs to the
           * canvas — the light chip read as chrome that had landed in the wrong place.
           *
           * The border takes the badge's colour, so the panel is keyed to the disc that
           * raised it. That is the whole reason the colour lives in one function: the disc
           * and its explanation cannot disagree about what red means.
           */
          className="w-72 max-w-none flex-col items-stretch gap-0 border bg-popover p-0 text-popover-foreground shadow-lg"
          /*
           * A speech-bubble arrow: the panel's outline OPENS where the arrow is.
           *
           * Three wrong answers before this, each instructive. `bg-popover` alone left
           * `fill-foreground` standing, so it drew a white diamond. Filling it with the
           * badge's colour fixed the visibility and lost the point — a solid wedge reads as
           * an object stuck to the panel rather than as the panel reaching toward the disc.
           * Bordering all four sides gave an outlined diamond FLOATING over the panel's own
           * top border, which is the artefact this fixes.
           *
           * The arrow is a square rotated 45°, so bordering two adjacent sides leaves
           * exactly the upward-pointing V. Its background is the panel's surface and it
           * paints above it, so it masks the segment of the panel's border it covers — which
           * is what makes the outline continuous instead of crossed.
           *
           * `rounded-none` because a 2px corner radius on a 10px square, rotated, rounds the
           * tip into a blob.
           *
           * The rotation is the primitive's own and is NOT restated here. Restating it per
           * side — to keep the borders on the visible edges after a flip — silently killed it:
           * `rotate-45` and `data-[side=bottom]:rotate-45` are the same tailwind-merge group,
           * so the variant won and then never matched, and the arrow rendered as an unrotated
           * square. Measured `transform: none` rather than guessed. The cost is that a flip
           * near the bottom of the viewport puts the V on the wrong two edges, which this
           * tooltip does not hit — it opens below a badge that is itself well above the fold.
           */
          arrowClassName="rounded-none border-t border-l bg-popover fill-transparent"
          arrowStyle={{ borderColor: colour }}
          style={{ borderColor: colour }}
        >
          <span className="flex items-center gap-2 px-3 pt-2.5 pb-1.5">
            <Icon aria-hidden className="size-4 shrink-0" style={{ color: colour }} />
            <span className="font-semibold">{badge.label}</span>
            {badge.value !== undefined && (
              <span className="ml-auto font-mono tabular-nums" style={{ color: colour }}>
                {badge.value}
              </span>
            )}
          </span>
          <span className="px-3 pb-2.5 text-xs leading-snug text-muted-foreground">
            {badge.description}
          </span>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/**
 * The badge's own glyph, as a React component.
 *
 * Keyed on the same strings `type-glyphs.ts` uses for the Pixi side, and it has to STAY in
 * step with them — the panel showing a different shape from the disc that raised it would be
 * worse than showing none. Two maps rather than one because the board needs lucide's raw
 * `IconNode` geometry to rasterise, and React needs a component; there is no single form
 * that serves both.
 *
 * The colour is NOT duplicated. It comes from `statusBadgeColourFor`, which the disc reads
 * too, so the one channel a reader has to learn cannot disagree with itself.
 */
const BADGE_ICON: Record<string, typeof CircleAlert> = {
  idle: CircleDashed,
  queueing: Hourglass,
  shedding: TrendingDown,
  saturated: TriangleAlert,
  down: PowerOff,
  errors: TriangleAlert,
  shed: TrendingDown,
  queued: Layers,
};
