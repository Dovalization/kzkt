/**
 * How much bigger the board's small targets are than they ship.
 *
 * **A test aid, and it exists because driving this board through synthetic pointer events
 * is unreliable at the shipped sizes.** An edge's end handle is ten screen pixels of
 * radius and a port dot about eleven, so a script aiming at one has to land within a
 * pixel or two — and a miss is silent: the press lands on the card instead and drags it,
 * which looks like the gesture failing rather than the aim failing. Two real defects were
 * nearly missed that way, and one was nearly reported as a product bug when it was a
 * coordinate error.
 *
 * It scales the DRAWN mark and the hit area together, deliberately. Growing only the hit
 * area would make the board easier to drive and stop it looking like the board people
 * use; growing only the mark would move the target away from what the pointer takes.
 *
 * **Not a preference and not a feature.** Nothing in the product sets it, there is no
 * control for it, and it is 1 unless a test turns it up. `board.tsx` reads
 * `?targets=<n>` from the address, which is a URL somebody has to type.
 */

/** The shipped size, and what every reader gets unless a test says otherwise. */
const SHIPPED = 1;

/**
 * The one mutable thing here, owned by a const so the rule about module-level `let`
 * holds: what changes is a field, and nothing can rebind the holder.
 */
const asked = { scale: SHIPPED };

/**
 * How much to multiply a target by. Called on the pointer path and per drawn mark, so it
 * is a bare read rather than anything that allocates.
 */
export const getTargetScale = (): number => asked.scale;

/**
 * Turn the targets up, or back to the shipped size.
 *
 * Clamped rather than trusted: this is fed from an address bar, and a zero would make
 * every mark unhittable while looking like nothing had happened.
 */
export const setTargetScale = (scale: number): void => {
  asked.scale = Number.isFinite(scale) ? Math.min(8, Math.max(SHIPPED, scale)) : SHIPPED;
};
