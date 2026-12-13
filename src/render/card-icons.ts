import { type Container } from "pixi.js";

import { type DetailTier, showsFigures } from "@/board/detail-tier";
import { buildStatusBadgeGroups, toBadgeGroupCounts } from "@/board/node-badges";
import { buildBodyRows } from "@/board/node-figures";
import {
  getStatusBadgeCentre,
  STATUS_BADGE_GLYPH_RATIO,
  STATUS_BADGE_RADIUS,
} from "@/board/node-frame";
import {
  BODY_GLYPH_RADIUS,
  buildCardBodyLayout,
  CREST,
  getCrestCentre,
} from "@/board/node-geometry";

import { getNodeLabel } from "./node-labels";
import {
  buildTypeIconResolver,
  getRowIcon,
  getStatusBadgeIcon,
  type PooledIcon,
  renderIcons,
} from "./type-icons";

import type { RenderableNode } from "./graph-layer";
import type { Projector } from "@/board/projection";
import type { Finding } from "kzkt/simulation/output";

/** The pools of the icons on a card's own stage, one per kind of mark. */
export interface CardIconPools {
  type: Map<string, PooledIcon>;
  statusBadge: Map<string, PooledIcon>;
  bodyRow: Map<string, PooledIcon>;
}

/** The glyphs wait until a footer is half open, so none sits on a disc that is still fading in. */
const GLYPH_OPENING = 0.5;

/** The glyphs drawn on each card's own stage: its type, its status badges and its body rows. */
export const renderCardIcons = (
  getStage: (nodeId: string) => Container | undefined,
  pools: CardIconPools,
  projector: Projector,
  renderables: readonly RenderableNode[],
  nodeFindings: ReadonlyMap<string, Finding>,
  tier: DetailTier,
  getFooterOpening: (nodeId: string) => number,
): void => {
  /*
   * The type glyph, knocked out of the crest `graph-layer` drew.
   *
   * `canvas-field` rather than a label tone: the disc is filled with the component's
   * category hue and the glyph is the hole in it, which is the same construction the
   * badge row uses one size down. Drawn at every tier, including `shape` — a crest is
   * the one mark on a card that says what the node IS, and that is worth most at the
   * distance where the figures are gone.
   */
  const typeIcon = buildTypeIconResolver("canvas-field");
  renderIcons(getStage, pools.type, renderables, (renderable) => {
    const icon = typeIcon(renderable);
    return icon
      ? [
          {
            slot: "type",
            icon,
            centre: projector.project(getCrestCentre(renderable.position)),
            radiusPx: Math.max(
              4,
              CREST.radius * CREST.glyphRatio * projector.getScaleAt(renderable.position),
            ),
          },
        ]
      : [];
  });
  /*
   * The badges, knocked out of the discs `graph-layer` drew.
   *
   * One pool for the whole row rather than one per badge, keyed by index — a node with
   * four badges and one with one share the pool and the eviction pass drops whichever
   * slots stopped being wanted. `buildStatusBadges` is the same function the discs
   * were placed from, so an icon cannot land on the wrong disc.
   */
  renderIcons(getStage, pools.statusBadge, renderables, (renderable) => {
    if (!showsFigures(tier) || getFooterOpening(renderable.id) < GLYPH_OPENING) return [];

    const radiusPx = Math.max(
      2.5,
      STATUS_BADGE_RADIUS * STATUS_BADGE_GLYPH_RATIO * projector.getScaleAt(renderable.position),
    );

    const groups = buildStatusBadgeGroups(renderable.state, nodeFindings.get(renderable.id));
    const badgeGroupCounts = toBadgeGroupCounts(groups);

    // The icon stays PER BADGE even though the colour is per group: the run
    // says how bad, and the shapes inside it say which three things.
    return groups.flatMap((group, groupIndex) =>
      group.badges.flatMap((badge, indexInGroup) => {
        const icon = getStatusBadgeIcon(badge);
        if (!icon) return [];

        return [
          {
            slot: `badge${groupIndex.toString()}.${indexInGroup.toString()}`,
            icon,
            centre: projector.project(
              getStatusBadgeCentre(renderable.position, badgeGroupCounts, groupIndex, indexInGroup),
            ),
            radiusPx,
          },
        ];
      }),
    );
  });

  /*
   * The icon beside each figure in a card's body.
   *
   * Its own pool, because a node draws up to five of these and the two pools above
   * draw one each — a shared pool would evict a body icon whenever the type icon for
   * the same node changed. The rows come from `buildBodyRows`, the same function the
   * text is placed from, so an icon cannot end up beside the wrong word.
   */
  renderIcons(getStage, pools.bodyRow, renderables, (renderable) => {
    if (!showsFigures(tier)) return [];

    const layout = buildCardBodyLayout(renderable.position);
    const radiusPx = Math.max(2.5, BODY_GLYPH_RADIUS * projector.getScaleAt(renderable.position));

    return buildBodyRows(
      renderable.state,
      renderable.component?.archetype,
      renderable.component?.baseline.shedAbove,
      renderable.waitedOn && getNodeLabel(renderable.waitedOn),
    ).flatMap((row, index) => {
      const slot = layout.rows[index];
      const icon = getRowIcon(row);
      if (!slot || !icon) return [];

      return [
        { slot: `row${index.toString()}`, icon, centre: projector.project(slot.glyph), radiusPx },
      ];
    });
  });
};
