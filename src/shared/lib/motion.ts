/**
 * The reader's motion preference, as the board and the frame both need it.
 *
 * Read at call time rather than during render: a media query resolved while
 * rendering is a value the server does not have, so seeding any rendered state
 * from it hydrates to a mismatch. Callers either read it in a handler or apply
 * it from an effect.
 */

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" && window.matchMedia(REDUCED_MOTION_QUERY).matches;

/**
 * Calls back whenever the preference turns ON, and once now if it already is.
 *
 * One direction on purpose. Turning the preference on is the reader asking for
 * stillness and must always be honoured; turning it off is not a request to
 * start moving, so a choice already made at the transport control survives it.
 */
export const onReducedMotion = (whenReduced: () => void): (() => void) => {
  if (typeof window === "undefined") return () => {};

  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  const apply = (): void => {
    if (query.matches) whenReduced();
  };

  apply();
  query.addEventListener("change", apply);
  return () => {
    query.removeEventListener("change", apply);
  };
};
