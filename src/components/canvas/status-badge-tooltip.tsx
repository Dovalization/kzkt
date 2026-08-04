"use client";

import { type RefObject } from "react";

import {
  CircleAlert,
  CircleDashed,
  Flag,
  Hourglass,
  Layers,
  PowerOff,
  TrendingDown,
  TriangleAlert,
} from "lucide-react";

import { Tooltip, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import { capitaliseLabel } from "@/engine/format";
import { type StatusBadge, statusBadgeGroupsFor } from "@/engine/node-badges";
import { worstFindingBySubject } from "@/engine/rules/evaluate";
import { CLIENT_REGISTRY as REGISTRY } from "@/lib/registry";
import { badgeLevelColour, toCssColour } from "@/render/palette";

import { useFindings } from "./findings-provider";
import { useInteraction } from "./interaction-provider";
import { useSolution, useSolvedScene } from "./solution-provider";

interface StackedBadgeProps {
  badge: StatusBadge;
  colour: string;
}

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
  const findings = useFindings();

  if (hovered?.kind !== "badge") return null;

  const node = scene.nodes.find((each) => each.id === hovered.id);
  const state = solution.nodes[hovered.id];
  const archetype = node ? REGISTRY.get(node.component)?.archetype : undefined;
  // The same list the discs were drawn from, finding and all — the row is packed,
  // so an index means nothing unless both sides agree about what leads it.
  const finding = worstFindingBySubject(findings, "node").get(hovered.id);
  const group = statusBadgeGroupsFor(state, archetype, finding)[hovered.index];

  // The row is packed, so an index that resolved a moment ago can resolve to nothing
  // now — a node recovering between the hover and this render drops a whole group out
  // from under it. Nothing, rather than a stale reading.
  if (!group) return null;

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

  // ONE colour for the panel, from the group's level — the same value the run of
  // discs was filled with, so the border and the marks that raised it agree.
  const colour = toCssColour(badgeLevelColour(group.level));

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
          sideOffset={6}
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
           * NO arrow. The primitive draws one, so it is hidden rather than absent.
           *
           * Four attempts at making it work are worth recording, because each failed for a
           * different reason and the last one nearly worked. A plain `bg-popover` left
           * `fill-foreground` standing and drew a white diamond. Filling it with the badge's
           * colour was visible and wrong — a solid wedge reads as an object stuck to the
           * panel rather than as the panel reaching toward the disc. Bordering all four sides
           * gave an outlined diamond floating over the panel's own top border. Bordering two
           * adjacent sides did give a real speech bubble, and still needed a pixel of nudge
           * because the primitive's offset assumes a borderless popup.
           *
           * It came out because none of that is load-bearing: the panel opens eight units
           * under the disc that raised it, and the disc is the only thing near it. An arrow
           * was disambiguating something that was never ambiguous.
           */
          arrowClassName="hidden"
          style={{ borderColor: colour }}
        >
          {/*
            Every mark in the run, stacked, because the group is what was hovered.
            Three reds are one claim about the node and reading them meant pointing
            at each disc in turn; this is the whole answer in one panel.

            Divided rather than spaced: they are separate marks, and a rule and a
            fault can sit together in here.
          */}
          {group.badges.map((badge) => (
            <StackedBadge key={badge.label} badge={badge} colour={colour} />
          ))}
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

/**
 * One mark inside a group's panel.
 *
 * The GLYPH is per mark even though the colour is per group, matching the discs:
 * the run says how bad, and the shapes inside it say which things. A finding
 * takes the flag it wears on the board and on an edge — one shape for "a rule
 * fired", learnt once.
 */
function StackedBadge({ badge, colour }: StackedBadgeProps) {
  const Icon = badge.severity
    ? Flag
    : (BADGE_ICON[badge.status && !badge.failing ? badge.status : badge.label] ?? CircleAlert);

  return (
    <span className="flex flex-col border-b border-border/60 last:border-b-0">
      <span className="flex items-start gap-2 px-3 pt-2.5 pb-1.5">
        <Icon aria-hidden className="mt-0.5 size-4 shrink-0" style={{ color: colour }} />
        <span className="font-semibold">{capitaliseLabel(badge.label)}</span>
        {badge.value !== undefined && (
          <span className="ml-auto font-mono tabular-nums" style={{ color: colour }}>
            {badge.value}
          </span>
        )}
      </span>
      <span className="px-3 pb-2.5 text-xs leading-snug text-muted-foreground">
        {badge.description}
      </span>
    </span>
  );
}
