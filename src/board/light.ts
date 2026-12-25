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

/** The opacity of an edge and of everything on it, its label and marks too, at this light level. */
export const toEdgeOpacityShare = (level: number): number =>
  DIM_SHARE.edge + (1 - DIM_SHARE.edge) * level;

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

/** Below this light a card says nothing: its words and figures go before its shape does. */
const WORDS_FROM = 0.5;

/**
 * How visible a card's words and figures are at this light level: none up to `WORDS_FROM`, then
 * rising to all of them at 1. A dim card keeps its shape and loses what it says.
 */
export const toWordsLevel = (level: number): number =>
  Math.min(1, Math.max(0, (level - WORDS_FROM) / (1 - WORDS_FROM)));

export const getLightLevel = (
  light: BoardLight | undefined,
  kind: "nodes" | "edges",
  id: string,
): number => (light ? (light[kind].get(id) ?? 0) : 1);
