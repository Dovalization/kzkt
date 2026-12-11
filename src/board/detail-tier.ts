import { ZOOM_RANGE } from "./camera";

/**
 * How much the board says, as a function of how close you are.
 *
 * The board drew one amount of detail at every zoom until this existed, which
 * made both ends wrong at once: a nine-node design framed to fit rendered five
 * numbers per card at four pixels of type, and a card filling half the viewport
 * rendered exactly the same five. Neither is a rendering bug — they are the
 * same correct answer to a question that changes with distance.
 *
 * **Zoom governs density; a click governs depth.** They are deliberately two
 * axes rather than one. Tying the edge face to a zoom threshold would open N
 * faces at once the moment you crossed it, which is the HTML-overlay failure
 * `CLAUDE.md` records — anchored to world positions, re-rendered on every camera
 * change — arriving by a different road. Zoom decides how much every mark says;
 * pointing at one decides whether that one says everything.
 *
 * In `board/` rather than `render/` because it is arithmetic on the camera with
 * no Pixi in it, and because three consumers need the same answer — the cards,
 * the edge annotations, and the hit test that must not offer a target for
 * something currently undrawn.
 */
export type DetailTier = "shape" | "reading" | "detail";

/**
 * Where each tier begins, in zoom.
 *
 * The projection is square-on with the focal length cancelling, so one world
 * unit is exactly `zoom` pixels — which is what lets these be derived from
 * legibility rather than chosen. A card is 192 world units wide and its body
 * type is 11.
 *
 * `reading` starts at 0.7 because 11 world units of type is 7.7px there, which
 * is the floor at which a figure is a figure rather than a smudge. Below it the
 * card keeps its status colour and its type icon — both of which survive being
 * small, since neither is read as a symbol — and drops everything that has to be
 * READ.
 *
 * `detail` starts at 1.8 because that is where a 192-unit card is 346px: wide
 * enough to carry a unit beside every figure without the row wrapping, which is
 * the whole of what the tier adds.
 */
export const DETAIL_TIER_ZOOM = { reading: 0.7, detail: 1.8 } as const;

export const toDetailTier = (zoom: number): DetailTier =>
  zoom >= DETAIL_TIER_ZOOM.detail
    ? "detail"
    : zoom >= DETAIL_TIER_ZOOM.reading
      ? "reading"
      : "shape";

/**
 * Whether a tier draws anything that has to be read.
 *
 * The one predicate worth naming, because every consumer asks it and none of
 * them cares which of the two legible tiers it got. Spelled against `shape`
 * rather than as a set of the other two so a fourth tier is legible by default
 * rather than silently blank.
 */
export const drawsFigures = (tier: DetailTier): boolean => tier !== "shape";

/**
 * The zoom band `shape` actually occupies, which is narrower than it looks.
 *
 * Worth stating because the floor is not a free parameter: `fitCamera` clamps
 * its result, so `ZOOM_RANGE.min` is also the widest design that can ever be
 * framed — about 4200 world units on a 1400px canvas. Lowering the floor to
 * widen this band would buy an unreadable tier at the cost of nothing else.
 */
export const SHAPE_TIER_ZOOM_RANGE = {
  from: ZOOM_RANGE.min,
  to: DETAIL_TIER_ZOOM.reading,
} as const;
