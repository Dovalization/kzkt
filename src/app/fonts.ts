import localFont from "next/font/local";

/**
 * The two families, declared once.
 *
 * Schibsted Grotesk carries the words a person wrote; Martian Mono carries
 * everything the system produced -- every figure and the whole canvas. Two
 * families, which is the cap.
 *
 * Split out of `layout.tsx` because Storybook needs the same two and never
 * renders a layout. Both `next/font` calls mint a HASHED family name at build
 * time, so a second declaration is not a copy of a string -- it is a second
 * font, with its own name, and `--font-mono-loaded` would then mean something
 * different depending on which entry point rendered. One module, two consumers.
 *
 * The faces are files in `typefaces/`, each family's latin subset as Google Fonts serves it, with
 * its OFL.txt beside it. A build fetches nothing: the Google loader failed a build whenever the
 * runner could not reach fonts.googleapis.com. The family name is the exported constant's name.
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
 * `document.fonts.ready` will happily resolve without. The sans declares 600 for
 * the frame's titles (UI.md §8.1).
 */
export const schibstedGrotesk = localFont({
  src: [
    {
      path: "./typefaces/schibsted-grotesk/SchibstedGrotesk-latin.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "./typefaces/schibsted-grotesk/SchibstedGrotesk-latin.woff2",
      weight: "500",
      style: "normal",
    },
    {
      path: "./typefaces/schibsted-grotesk/SchibstedGrotesk-latin.woff2",
      weight: "600",
      style: "normal",
    },
  ],
  display: "block",
  adjustFontFallback: false,
  fallback: ["Schibsted Grotesk Fallback"],
  variable: "--font-sans-loaded",
});

export const martianMono = localFont({
  src: [
    { path: "./typefaces/martian-mono/MartianMono-latin.woff2", weight: "400", style: "normal" },
    { path: "./typefaces/martian-mono/MartianMono-latin.woff2", weight: "700", style: "normal" },
  ],
  display: "block",
  adjustFontFallback: false,
  fallback: ["Martian Mono Fallback"],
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
export const fontVariables = `${schibstedGrotesk.variable} ${martianMono.variable}`;
