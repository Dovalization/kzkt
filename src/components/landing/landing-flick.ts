/** A flick moves once its wheel travel passes this, and its tail is spent until a pause this long. */
const FLICK_UNITS = 20;
const FLICK_GAP_MS = 160;
const FLICK_LOCK_MS = 650;
/** A new flick waits until the scroll reaches its stop, or this long past the lock. */
const SETTLE_MS = 900;
/** Inside a tail, a wheel this much stronger than the one before is a new swipe, not inertia. */
const SWIPE_RISE_RATIO = 1.5;
const SWIPE_LEAST_UNITS = 4;

/** What the page has heard of the wheel so far. Distances are in CSS pixels. */
export interface FlickState {
  lastAtMs: number;
  lastDeltaUnits: number;
  lockedUntilMs: number;
  sumUnits: number;
  /** The flick has moved, and what is left of it is spent. */
  isTail: boolean;
}

export const QUIET_FLICK: FlickState = {
  lastAtMs: Number.NEGATIVE_INFINITY,
  lastDeltaUnits: 0,
  lockedUntilMs: Number.NEGATIVE_INFINITY,
  sumUnits: 0,
  isTail: false,
};

/** One wheel event, with the event's own time, so a long frame inside a flick is not a pause. */
export interface WheelReading {
  atMs: number;
  deltaUnits: number;
  sidewaysUnits: number;
  stopIndex: number;
  lastStopIndex: number;
  /** The scroll has not reached the stop that the last flick chose. */
  isSettling: boolean;
}

/** Pass: the browser scrolls. Spend: nothing moves. Move: the page goes to one stop. */
export type FlickAnswer =
  { kind: "pass" } | { kind: "spend" } | { kind: "move"; stopIndex: number };

/** One flick is one stop: the first wheel events of a flick move, and the rest of it is spent. */
export const readFlick = (
  state: FlickState,
  wheel: WheelReading,
): { state: FlickState; answer: FlickAnswer } => {
  const isSideways = Math.abs(wheel.sidewaysUnits) > Math.abs(wheel.deltaUnits);
  const isPastEnd = wheel.stopIndex === wheel.lastStopIndex && wheel.deltaUnits > 0;
  if (isSideways || isPastEnd) return { state, answer: { kind: "pass" } };

  const sizeUnits = Math.abs(wheel.deltaUnits);
  const isPause = wheel.atMs - state.lastAtMs >= FLICK_GAP_MS;
  const isNewSwipe =
    state.isTail &&
    sizeUnits >= SWIPE_LEAST_UNITS &&
    sizeUnits > state.lastDeltaUnits * SWIPE_RISE_RATIO;
  const heard = { ...state, lastAtMs: wheel.atMs, lastDeltaUnits: sizeUnits };
  const isLocked =
    wheel.atMs < state.lockedUntilMs ||
    (wheel.isSettling && wheel.atMs < state.lockedUntilMs + SETTLE_MS);
  const isSpentTail = state.isTail && !isPause && !isNewSwipe;
  if (isLocked || isSpentTail) return { state: heard, answer: { kind: "spend" } };

  const sumUnits = (isPause ? 0 : state.sumUnits) + wheel.deltaUnits;
  if (Math.abs(sumUnits) < FLICK_UNITS) {
    return { state: { ...heard, sumUnits, isTail: false }, answer: { kind: "spend" } };
  }
  const stopIndex = Math.min(
    wheel.lastStopIndex,
    Math.max(0, wheel.stopIndex + Math.sign(sumUnits)),
  );
  return {
    state: { ...heard, sumUnits: 0, isTail: true, lockedUntilMs: wheel.atMs + FLICK_LOCK_MS },
    answer: { kind: "move", stopIndex },
  };
};
