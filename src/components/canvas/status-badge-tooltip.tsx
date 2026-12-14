"use client";

import { type RefObject } from "react";

import { buildWorstFindingBySubject } from "kzkt/simulation/rules/findings-pipeline";

import { buildStatusBadgeGroups, type StatusBadge } from "@/board/node-badges";
import { BADGE_LEVEL_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { capitaliseLabel } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { useFindings } from "./findings-provider";
import { MarkTooltip } from "./hover-panel";
import { useInteraction } from "./interaction-provider";
import { useSolution } from "./solution-provider";
import { StatusIcon } from "./status-icon";

interface StackedBadgeProps {
  badge: StatusBadge;
  /** The Tailwind class that paints this run, from its group's level. */
  tone: string;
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
 * What a badge under a card means, on hover. The badges carry no label, which is why they fit, and it is
 * why the fault figures could leave the card body. `CLAUDE.md` names the test that lets this be HTML over
 * the canvas.
 *
 * There is no DOM element to attach it to, because the badge is drawn in Pixi. `HoverPanel` takes a
 * virtual anchor for that.
 */
export function StatusBadgeTooltip({ hostRef }: StatusBadgeTooltipProps) {
  const hovered = useInteraction((state) => state.hovered);
  const solution = useSolution();
  const findings = useFindings();

  if (hovered?.kind !== "badgeGroup") return null;

  const state = solution.nodes[hovered.nodeId];
  // The same list the discs were drawn from, finding and all — the row is packed,
  // so an index means nothing unless both sides agree about what leads it.
  const finding = buildWorstFindingBySubject(findings, "node").get(hovered.nodeId);
  const group = buildStatusBadgeGroups(state, finding)[hovered.index];

  // The row is packed, so an index that resolved a moment ago can resolve to nothing
  // now — a node recovering between the hover and this render drops a whole group out
  // from under it. Nothing, rather than a stale reading.
  if (!group) return null;

  const { screen } = hovered;

  // ONE colour for the panel, from the group's level — the same value the run of
  // discs was filled with, so the border and the badges that raised it agree.
  const level = BADGE_LEVEL_COLOUR[group.level];

  return (
    <MarkTooltip
      hostRef={hostRef}
      screen={screen}
      tone={level}
      // Below, because the row is already below the card: above would cover the
      // very node the badge belongs to. Centred on the disc, which is what
      // anchoring to the badge's rect rather than the pointer's position buys.
      side="bottom"
      align="center"
    >
      {/*
        Every badge in the run, stacked, because the group is what was hovered.
        Three reds are one claim about the node and reading them meant pointing
        at each disc in turn; this is the whole answer in one panel.

        Divided rather than spaced: they are separate badges, and a rule and a
        fault can sit together in here.
      */}
      {group.badges.map((badge) => (
        <StackedBadge key={badge.label} badge={badge} tone={TEXT_TONE[level]} />
      ))}
    </MarkTooltip>
  );
}

/**
 * One badge inside a group's panel.
 *
 * The ICON is per badge even though the colour is per group, matching the discs: the run
 * says how bad, and the shapes inside it say which things. `badge`'s own fields — label,
 * status, isFailing, severity — are exactly what `StatusIcon` resolves a shape from, the same
 * fields `getStatusBadgeIcon` reads on the Pixi side; passed straight through rather than
 * re-derived, so the panel cannot show a different shape from the disc that raised it.
 */
function StackedBadge({ badge, tone }: StackedBadgeProps) {
  return (
    <span className="flex flex-col border-b border-border/60 last:border-b-0">
      <span className="flex items-start gap-2 px-3 pt-2.5 pb-1.5">
        <StatusIcon
          label={badge.label}
          status={badge.status}
          isFailing={badge.isFailing}
          severity={badge.severity}
          aria-hidden
          className={cn("mt-0.5 size-4 shrink-0", tone)}
        />
        <span className="font-medium">{capitaliseLabel(badge.label)}</span>
        {badge.value !== undefined && (
          <span className={cn("ml-auto font-mono", tone)}>{badge.value}</span>
        )}
      </span>
      <span className="px-3 pb-2.5 text-xs leading-snug text-muted-foreground">
        {badge.description}
      </span>
    </span>
  );
}
