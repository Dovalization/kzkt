/**
 * The theme, and the seam that reads it.
 *
 * One place, because the app kept its look in two and had to keep them in step
 * by hand. Colours were 31 integers in `shared/lib/colours.ts` for Pixi against
 * 23 hex tokens in `globals.css` for the frame, with `toCssColour` converting
 * at twenty call sites; the typeface was two copies of a family string in
 * `render/` that no CSS token could reach. Both drifted where nobody looked --
 * `--muted-foreground` and the canvas's label colour were meant to be one idea
 * and sat a factor of two apart in contrast.
 *
 * `globals.css` is the source. This resolves it: a colour becomes the integer
 * Pixi wants, a family becomes the string a `TextStyle` wants, and the sizes the
 * board draws at live beside them rather than as literals scattered through the
 * layers.
 *
 * Here rather than in `shared/` because reading the cascade needs a document,
 * and `render/` is impure by declaration. No context under the ESLint fence
 * imports any of this -- only `render/` and `components/`, and the frame reaches
 * the same tokens through Tailwind classes.
 */

import { STATUS_COLOUR } from "@/shared/lib/colours";

import type { CardRow } from "@/board/node-figures";

/**
 * Resolved once per token and kept.
 *
 * A custom property costs a `getComputedStyle` to read, and the board asks for
 * colours inside its draw path — per node, per frame, while the ticker runs.
 * Reading through the cascade sixty times a second for a value that cannot
 * change without a reload is the one way this trade could have cost anything.
 */
const resolved = new Map<string, number>();

/**
 * `#rrggbb` to the integer Pixi wants.
 *
 * Only the six-digit form, deliberately: every token in the theme is written
 * that way, and quietly accepting `#rgb` or `rgb()` would let a value through
 * that resolves to a colour nobody chose. A token that cannot be read is a
 * theme error, and `getThemeColour` says so rather than guessing.
 */
const parseHex = (value: string): number | undefined =>
  /^#[0-9a-f]{6}$/i.test(value) ? Number.parseInt(value.slice(1), 16) : undefined;

/**
 * One theme colour, as an integer.
 *
 * Throws on a token the stylesheet does not define. That is the right shape for
 * a value the board cannot draw without: a silent fallback would paint some
 * default over the whole canvas and leave the reason three layers away, where
 * the two-palettes problem lived for as long as it did.
 */
export const getThemeColour = (token: string): number => {
  const cached = resolved.get(token);
  if (cached !== undefined) return cached;

  const declared = getComputedStyle(document.documentElement).getPropertyValue(`--${token}`).trim();
  const value = parseHex(declared);

  if (value === undefined) {
    throw new Error(
      `theme: --${token} is ${declared === "" ? "not defined" : `"${declared}"`}, expected #rrggbb`,
    );
  }

  resolved.set(token, value);
  return value;
};

/**
 * Forget everything read so far.
 *
 * For a test that swaps the stylesheet under a already-warm cache, and for the
 * day this app grows a second theme — at which point the cache above becomes
 * the thing standing between a switch and the board.
 */
export const forgetThemeColours = (): void => {
  resolved.clear();
};

/**
 * Resolved from the CSS custom property rather than written here, because
 * `next/font` mints a hashed family name at build time that no source file can
 * name. `--font-mono-loaded` is set on `<html>` by `layout.tsx`.
 *
 * Read once per call rather than cached: it is only asked for while building a
 * `Text`, and a stale answer here is the exact bug this file exists to avoid.
 */
export const getThemeFont = (): string => {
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
export const waitForTheme = async (): Promise<void> => {
  if (typeof document === "undefined") return;
  await document.fonts.ready;
};

/**
 * The sizes the board sets text at, in world units.
 *
 * Pixi takes a number rather than a class, so these cannot be theme tokens the
 * way the colours are — but they can at least be in one place, which is what
 * this file's own header promised while six literals sat in `node-labels.ts`
 * and the layer beside it. Naming them is what let `Design System/Typography`
 * show the board's scale beside the frame's without copying the numbers into
 * a story, where they would have drifted the moment anybody tuned one.
 *
 * Not a ramp, and deliberately not aligned to the frame's `text-*` steps: a
 * card is 192x120 world units with five rows in it, so what governs these is
 * how much fits, not the type scale a paragraph is read at.
 */
export const TEXT_SIZE = {
  /** The node's name, and the replica count beside it. */
  nodeLabel: 13,
  /** A body row's label and its value — the five figures under the name. */
  nodeRow: 11,
  /** The percentage inside the usage meter. */
  nodeMeter: 10,
} as const;

/**
 * The board's own colours, each resolved from its token on the way out.
 *
 * Getters rather than a built object, because the theme cannot be read at
 * module scope: this file is imported during SSR where there is no document,
 * and eagerly resolving would throw before the app rendered a frame. A getter
 * asks at draw time, by which point `waitForTheme` has run and the cache above
 * makes the second ask free.
 *
 * `error` and `errorGlyph` point at `--destructive` and its foreground rather
 * than at canvas tokens of their own. They were already those exact values,
 * matched by hand; naming the token is what stops them drifting apart the way
 * the label colours did.
 */
/**
 * How strongly something carrying NO traffic is drawn.
 *
 * Shared between an idle edge's line and an idle node's readings because it is
 * one rule stated in two places — nothing flows here — and two constants would
 * drift into two different claims. High enough to read as a drawn thing rather
 * than a ghost: the mark is not disabled, and nothing about it is unavailable.
 */
export const IDLE_ALPHA = 0.65;

export const PALETTE = {
  get field() {
    return getThemeColour("canvas-field");
  },
  get gridMajor() {
    return getThemeColour("canvas-grid-major");
  },
  get gridMinor() {
    return getThemeColour("canvas-grid-minor");
  },
  get nodeFill() {
    return getThemeColour("canvas-node-fill");
  },
  get nodeHeader() {
    return getThemeColour("canvas-node-header");
  },
  get nodeStroke() {
    return getThemeColour("canvas-node-stroke");
  },
  get nodeSelected() {
    return getThemeColour("canvas-node-selected");
  },
  get groupFill() {
    return getThemeColour("canvas-group-fill");
  },
  get groupStroke() {
    return getThemeColour("canvas-group-stroke");
  },
  get marquee() {
    return getThemeColour("canvas-marquee");
  },
  get stepperFill() {
    return getThemeColour("canvas-stepper-fill");
  },
  get stepperMark() {
    return getThemeColour("canvas-stepper-mark");
  },
  get portIn() {
    return getThemeColour("canvas-port-in");
  },
  get portOut() {
    return getThemeColour("canvas-port-out");
  },
  get edge() {
    return getThemeColour("canvas-edge");
  },
  get edgeChosen() {
    return getThemeColour("canvas-edge-chosen");
  },
  get flow() {
    return getThemeColour("canvas-flow");
  },
  get label() {
    return getThemeColour("canvas-label");
  },
  get labelDim() {
    return getThemeColour("canvas-label-dim");
  },
  get meterTrack() {
    return getThemeColour("canvas-meter-track");
  },
  get gauge() {
    return getThemeColour("canvas-gauge");
  },
  get error() {
    return getThemeColour("destructive");
  },
  get errorGlyph() {
    return getThemeColour("destructive-foreground");
  },
};

/** The colour of a row the status has taken, or undefined for a row that is a plain figure. */
export const getRowStatusColour = (row: CardRow): number | undefined => {
  const tone = row.isFailing ? STATUS_COLOUR.saturated : row.status && STATUS_COLOUR[row.status];
  return tone ? getThemeColour(tone) : undefined;
};

/**
 * The colour of a card's status, which the outline, the crest ring and the status word all
 * use. The row that writes the status gives it. A card with nothing wrong has none.
 */
export const getCardStatusColour = (rows: CardRow[]): number | undefined =>
  rows.map(getRowStatusColour).find((colour) => colour !== undefined);
