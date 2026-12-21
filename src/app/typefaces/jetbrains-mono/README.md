# JetBrains Mono, as the app ships it

`JetBrainsMono-latin.woff2` is a subset of JetBrains Mono 2.304. The source is
`fonts/variable/JetBrainsMono[wght].ttf` in `JetBrainsMono-2.304.zip`, from the v2.304 release at
<https://github.com/JetBrains/JetBrainsMono/releases>. `OFL.txt` is the licence from the same zip.

The app does not load this face from Google Fonts. The latin file from Google has no `≤` and
no `≥`. The app writes each comparison with one of these signs (UI.md §8.1).

To make the file again, use fontTools:

1. Instance the variable font at the weights 400 to 700.
2. Keep the characters in this list. The list is the Google Fonts latin range (U+0000–00FF,
   U+0131, U+0152–0153, U+02BB–02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329,
   U+2000–206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD).
3. Add the arrow U+2192 and the signs U+2248 and U+2264–2265. Add the combining accents
   U+0300–0303 and U+0323.
4. Keep the layout features `calt`, `ccmp`, `locl`, `kern`, `mark` and `mkmk`. `calt` has the
   code ligatures, which draw a pair such as `!=` as one sign. The app uses no other feature.
5. Set `unitsPerEm` in the `head` table to 909. The outlines stay the same, so each glyph is
   1000 / 909 = 1.1 times larger. This is the 110% of UI.md §3.
6. Save as WOFF2. Keep the names of the font: the licence reserves no name.
