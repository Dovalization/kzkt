/**
 * The one font the canvas draws in, and the wait that has to happen first.
 *
 * The board is machine territory — a node's name comes from the registry, a row
 * label is a figure's name, a value is a number. Nothing on a card was written
 * by a person, so the whole surface is mono while the frame keeps the sans for
 * prose.
 *
 * ── Why this is a module and not two constants ───────────────
 *
 * It was two: `node-labels.ts` and `cursor-layer.ts` each held their own
 * `FONT = "ui-sans-serif, system-ui"`. They agreed by coincidence, with nothing
 * enforcing it, and neither knew about the CSS tokens in `globals.css` — which
 * led with a different family and would have diverged the moment either was
 * edited.
 */

/**
 * Resolved from the CSS custom property rather than written here, because
 * `next/font` mints a hashed family name at build time that no source file can
 * name. `--font-mono-loaded` is set on `<html>` by `layout.tsx`.
 *
 * Read once per call rather than cached: it is only asked for while building a
 * `Text`, and a stale answer here is the exact bug this file exists to avoid.
 */
export const boardFont = (): string => {
  if (typeof document === "undefined") return FALLBACK;

  const loaded = getComputedStyle(document.documentElement)
    .getPropertyValue("--font-mono-loaded")
    .trim();

  return loaded ? `${loaded}, ${FALLBACK}` : FALLBACK;
};

/**
 * Terminal generic included, which the old constants lacked — without one, a
 * browser that resolves neither family falls to Pixi's own `TextStyle` default
 * of `Arial`, silently and on a different metric.
 */
const FALLBACK = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

/**
 * Block until the faces are actually usable.
 *
 * Pixi caches text TWICE and neither cache watches fonts. `CanvasTextMetrics`
 * keys ascent and descent on the CSS font string; `AbstractTextSystem` keys the
 * rendered texture on content, style and resolution. The font NAME is in both
 * keys — its READINESS is in neither, and nothing calls `clearMetrics()`.
 *
 * So a single `Text` built before the face resolves caches the fallback's
 * metrics under a key that never changes again, for strings like `Replicas` and
 * `Usage` that every node on the board holds at once. The cards would size to
 * one font and draw in another, for the rest of the session.
 *
 * `document.fonts.ready` is the whole fix, and it belongs here rather than at
 * each call site: `createBoardView` runs before any `Text` exists, which is the
 * only moment where waiting costs nothing and covers everything.
 */
export const waitForBoardFont = async (): Promise<void> => {
  if (typeof document === "undefined") return;
  await document.fonts.ready;
};
