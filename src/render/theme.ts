/**
 * The board's colours, resolved from the theme rather than defined twice.
 *
 * Pixi wants an integer and CSS wants a string, and that difference is how the
 * palette ended up written down in both worlds and matched by hand: 31 numbers
 * in `shared/lib/palette.ts` against 23 hex tokens in `globals.css`, with
 * `toCssColour` converting between them at twenty call sites in the frame. The
 * two drifted where nobody was looking — `--muted-foreground` and
 * `PALETTE.labelDim` were meant to be one idea and sat a factor of two apart in
 * contrast.
 *
 * `globals.css` is the source now. This reads it and hands Pixi its integers,
 * which is the same trade `board-font.ts` already makes for the typeface: the
 * DOM knows, `render/` is allowed to ask, and no pure context has to.
 *
 * Safe to do here and nowhere else. No context under the ESLint fence imports
 * the palette — only `render/`, which is impure by declaration, and
 * `components/`, which will reach these through Tailwind classes instead.
 */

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
 * theme error, and `themeColour` says so rather than guessing.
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
export const themeColour = (token: string): number => {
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
