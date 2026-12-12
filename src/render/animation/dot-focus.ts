import type { Point } from "@/board/projection";
import type { HoveredPort } from "@/render/graph-layer";
import type { EdgeSide } from "kzkt/design/design";

/**
 * The eased state behind a card's port dots — which one is addressed, and how
 * far each card's dots have arrived.
 *
 * **Its own module because it is the only state in the render loop that is not
 * pushed.** Everything else `board-view` draws from is handed to it by
 * `board.tsx`; these two are integrated per frame from a wall clock, and the
 * loop's job is to call `step` and draw the answer. Keeping them here is also
 * what got `board-view.ts` back under its line budget.
 *
 * Both are stepped LINEARLY and eased at the point of use — see
 * `animation/easing.ts`. Stepping a curve is harder to stop cleanly, and the
 * same progress feeds a radius that wants an overshoot and an alpha that must
 * not have one.
 */

/**
 * How long the addressed dot takes to come forward, in milliseconds.
 *
 * Short enough to feel like the dot answering the pointer rather than a
 * transition being played at you — past about 150ms a hover response reads as
 * lag on the way in and as a smear on the way out. `easeOutBack` spends most of
 * it in the first third, so it lands sooner than the number looks.
 */
const FOCUS_MS = 90;

/**
 * How long a card's dots take to arrive, in milliseconds.
 *
 * It started slower than `FOCUS_MS`, on the reading that a card saying what it
 * offers is a calmer event than a dot answering a pointer already on it. It is
 * not — at 140ms the dots trail the card they belong to, which reads as the
 * board thinking about it.
 *
 * Its own constant even though it now agrees, because they answer different
 * questions and the next nudge to one should not have to be argued for the other.
 */
const APPEAR_MS = 90;

/**
 * The most dots on one card the ease will track.
 *
 * Four sides at rest; with a line in the air each side offers one slot per edge
 * already on it plus one for the new one, so the count is open-ended. This
 * bounds the EASE, not the dots — a card with more draws them all and eases the
 * first twenty, which is a case nobody will see and a loop that cannot run away.
 */
const MAX_FOCUSED_DOTS = 20;

/** Below this a dot has not yet grown enough to carry the glyph, or has receded past it. */
const VISIBLE_FOCUS = 0.01;

/** No card but the addressed one has a dot focused, and they all share this. */
export const EMPTY_DOT_FOCUS: ReadonlyMap<number, number> = new Map();

export interface DotFocusFrame {
  /** How addressed each dot on the focused card is, keyed by candidate index. */
  buildDotFocus: (nodeId: string) => ReadonlyMap<number, number>;
  /** How far a card's dots have arrived, 0 when it is not offering any. */
  getAppearanceShare: (nodeId: string) => number;
  /** The card the focus values describe, held until they settle back to zero. */
  focusedNodeId: string | undefined;
  /** Whether either ease still has somewhere to go, so the loop asks for a frame. */
  isMoving: boolean;
}

export interface DotFocusInput {
  /** Milliseconds since the previous frame of any kind, already clamped. */
  deltaMs: number;
  /** The dot the pointer addresses, however it came to be addressed. */
  hoveredPort: HoveredPort | undefined;
  /** The candidates a card offers, in the order they are drawn. */
  toCandidates: (nodeId: string) => readonly { side: EdgeSide; point: Point }[];
  /** Which cards are offering dots at all. */
  offering: ReadonlySet<string>;
  /** Every card on the board, so one that stops offering can fade out. */
  present: readonly string[];
}

/**
 * WHICH dot, as its index in the card's own candidate list.
 *
 * A side names one, because this only ever runs at REST and a card at rest
 * offers one dot per side. With a line in the air a side can carry several
 * slots and would name none of them in particular — which is one of the reasons
 * the treatment does not run then. `board-view`.
 */
const findAddressedIndex = (
  hoveredPort: HoveredPort,
  candidates: readonly { side: EdgeSide; point: Point }[],
): number => candidates.findIndex(({ side }) => side === hoveredPort.side);

/** One value stepped toward its target, and whether it has further to go. */
const getSteppedValue = (current: number, target: number, step: number): number =>
  current < target ? Math.min(target, current + step) : Math.max(target, current - step);

export const createDotFocus = () => {
  const focus = new Map<number, number>();
  const fade = new Map<string, number>();
  /*
   * Which card `focus` describes, kept until its dots have settled back.
   *
   * Dropping it with the pointer would leave the fade-out with no card to draw
   * on — a dot that had grown would blink away at full size instead of receding.
   */
  const held: { node: string | undefined; addressedSlot: number } = {
    node: undefined,
    // The slot the pointer addresses now, or -1 — kept so the glyph can follow it.
    addressedSlot: -1,
  };

  return {
    step: ({
      deltaMs,
      hoveredPort,
      toCandidates,
      offering,
      present,
    }: DotFocusInput): DotFocusFrame => {
      const wanted = hoveredPort
        ? findAddressedIndex(hoveredPort, toCandidates(hoveredPort.nodeId))
        : -1;
      held.addressedSlot = wanted;

      const isStillEasing = [...focus.values()].some((at) => at > 0);
      if (hoveredPort) held.node = hoveredPort.nodeId;
      else if (!isStillEasing) held.node = undefined;

      const focusStep = deltaMs / FOCUS_MS;
      const isSettling = Array.from({ length: MAX_FOCUSED_DOTS }, (_, slot) => {
        const target = slot === wanted ? 1 : 0;
        const current = focus.get(slot) ?? 0;
        if (current === target) return false;

        const next = getSteppedValue(current, target, focusStep);
        if (next === 0) focus.delete(slot);
        else focus.set(slot, next);

        return next !== target;
      }).some(Boolean);

      const appearStep = deltaMs / APPEAR_MS;
      const isArriving = present
        .map((id) => {
          const target = offering.has(id) ? 1 : 0;
          const current = fade.get(id) ?? 0;
          if (current === target) return false;

          const next = getSteppedValue(current, target, appearStep);
          // Dropped at zero rather than left at it, so the map holds the cards
          // showing dots and not every card ever pointed at.
          if (next === 0) fade.delete(id);
          else fade.set(id, next);

          return next !== target;
        })
        .some(Boolean);

      return {
        buildDotFocus: (nodeId) => (held.node === nodeId ? focus : EMPTY_DOT_FOCUS),
        getAppearanceShare: (nodeId) => fade.get(nodeId) ?? 0,
        focusedNodeId: held.node,
        isMoving: isSettling || isArriving,
      };
    },

    /**
     * The dot the glyph rides, and its eased value.
     *
     * The addressed dot once it has started to come forward, so the glyph follows
     * the pointer when it crosses from one dot to the next. Before that, and once
     * the pointer has left, the dot that is still receding — the highest one, not
     * the lowest index, so two dots mid-cross-fade never hand the glyph to the
     * one that is almost gone.
     */
    getFocusedSlot: (): { slot: number; focus: number } | undefined => {
      const visible = Array.from({ length: MAX_FOCUSED_DOTS }, (_, slot) => ({
        slot,
        focus: focus.get(slot) ?? 0,
      })).filter(({ focus: at }) => at > VISIBLE_FOCUS);

      return (
        visible.find(({ slot }) => slot === held.addressedSlot) ??
        visible.reduce<{ slot: number; focus: number } | undefined>(
          (strongest, dot) => (strongest && strongest.focus >= dot.focus ? strongest : dot),
          undefined,
        )
      );
    },
  };
};
