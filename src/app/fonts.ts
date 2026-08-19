import { Martian_Mono, Schibsted_Grotesk } from "next/font/google";

/**
 * The two families, declared once.
 *
 * Schibsted Grotesk carries the words a person wrote; Martian Mono carries
 * everything the system produced -- every figure, the wordmark, and the whole
 * canvas. Two families, which is the cap.
 *
 * Split out of `layout.tsx` because Storybook needs the same two and never
 * renders a layout. Both `next/font` calls mint a HASHED family name at build
 * time, so a second declaration is not a copy of a string -- it is a second
 * font, with its own name, and `--font-mono-loaded` would then mean something
 * different depending on which entry point rendered. One module, two consumers.
 *
 * `display: "block"` rather than the usual `swap`, because the canvas is not a
 * DOM text node it can re-flow. Pixi measures a string once and caches the
 * metrics against the font NAME, never against whether that font had loaded --
 * so a swap mid-session leaves every node card sized to the fallback with the
 * real glyphs inside it. `createBoardView` waits for `document.fonts.ready`
 * before it builds anything, and blocking here is what makes that wait short.
 *
 * Weights are declared rather than left to the variable range: the canvas is
 * the only consumer of 700, and a weight no DOM node requests is a weight
 * `document.fonts.ready` will happily resolve without. The sans lost 600 for
 * that reason -- the four canvas tooltip titles were its only callers, and they
 * say what the frame's own titles say at 500.
 */
export const sans = Schibsted_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "block",
  variable: "--font-sans-loaded",
});

export const mono = Martian_Mono({
  subsets: ["latin"],
  weight: ["400", "700"],
  display: "block",
  variable: "--font-mono-loaded",
});

/**
 * Both variables, for the element that has to carry them.
 *
 * `globals.css` builds `--font-mono` as `var(--font-mono-loaded), <system tail>`,
 * and an undefined custom property does NOT fall through to the rest of the
 * list -- it invalidates the whole declaration. So a root without this class
 * does not get system monospace, it gets whatever `font-family` it inherited,
 * which is why the tail is a safety net for a face that fails to LOAD rather
 * than for one that was never declared.
 */
export const fontVariables = `${sans.variable} ${mono.variable}`;
