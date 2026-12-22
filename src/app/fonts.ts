import localFont from "next/font/local";

/**
 * The two families, declared once.
 *
 * IBM Plex Sans carries the words a person wrote; JetBrains Mono carries
 * everything the system produced -- every figure and the whole canvas. Two
 * families, which is the cap.
 *
 * Split out of `layout.tsx` because Storybook needs the same two and never
 * renders a layout. Both `next/font` calls mint a HASHED family name at build
 * time, so a second declaration is not a copy of a string -- it is a second
 * font, with its own name, and `--font-mono-loaded` would then mean something
 * different depending on which entry point rendered. One module, two consumers.
 *
 * Both are files in `typefaces/`, so a build asks no font service for anything. The sans is IBM's
 * own files, unchanged: the licence reserves the name "Plex" for them, so do not make a subset or
 * another format of one. The mono's 110% is in the file rather than a `size-adjust` here:
 * Storybook's font plugin puts these arguments in a URL without encoding them, and the "%" makes
 * that URL malformed. Each folder's README says where its files came from.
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
export const ibmPlexSans = localFont({
  src: [
    {
      path: "./typefaces/ibm-plex-sans/IBMPlexSans-Regular.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "./typefaces/ibm-plex-sans/IBMPlexSans-Medium.woff2",
      weight: "500",
      style: "normal",
    },
    {
      path: "./typefaces/ibm-plex-sans/IBMPlexSans-SemiBold.woff2",
      weight: "600",
      style: "normal",
    },
  ],
  display: "block",
  variable: "--font-sans-loaded",
});

export const jetbrainsMono = localFont({
  src: [
    {
      path: "./typefaces/jetbrains-mono/JetBrainsMono-latin.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "./typefaces/jetbrains-mono/JetBrainsMono-latin.woff2",
      weight: "700",
      style: "normal",
    },
  ],
  display: "block",
  adjustFontFallback: false,
  fallback: ["JetBrains Mono Fallback"],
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
export const fontVariables = `${ibmPlexSans.variable} ${jetbrainsMono.variable}`;
