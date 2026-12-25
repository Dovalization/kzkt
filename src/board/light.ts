/**
 * How lit each card and edge is, from 0 (dim) to 1, set from outside the board. An id the maps
 * do not name is dim; no light at all means everything is lit. `lift` moves a card up by that
 * many screen pixels, for a struck card's bounce.
 */
export interface BoardLight {
  nodes: ReadonlyMap<string, number>;
  edges: ReadonlyMap<string, number>;
  lift: ReadonlyMap<string, number>;
}

/** A dim edge keeps this share of its opacity, so the design stays readable. */
export const DIM_SHARE = { edge: 0.28 };

/**
 * A dim card keeps this share of each colour channel. It stays opaque, so the grid behind it does
 * not show through, and it is a little warmer than grey, so its blue does not carry.
 */
const CARD_DIM_SHARE = { red: 0.55, green: 0.51, blue: 0.47 };

/** The tint that dims a card at this light level: the dim share at 0, white at 1. */
export const toCardTint = (level: number): number => {
  const toChannel = (share: number) => Math.round(255 * (share + (1 - share) * level));
  return (
    (toChannel(CARD_DIM_SHARE.red) << 16) +
    (toChannel(CARD_DIM_SHARE.green) << 8) +
    toChannel(CARD_DIM_SHARE.blue)
  );
};

export const getLightLevel = (
  light: BoardLight | undefined,
  kind: "nodes" | "edges",
  id: string,
): number => (light ? (light[kind].get(id) ?? 0) : 1);
