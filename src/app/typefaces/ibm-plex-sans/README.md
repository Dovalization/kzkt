# IBM Plex Sans, as the app ships it

The nine WOFF2 files and `OFL.txt` come from the npm package `@ibm/plex-sans`, version 1.1.0,
which IBM publishes. The integrity value of that package archive is
`sha512-WPgvO6Yfj2w5YbhyAr1tv95RUz4LRJlqN+CmYvBglabXteufP1D1E9BABMde+ZIKdRbFJDoKF5eQzfhpnbgZcQ==`.

| File here                           | File in the package                                   |
| ----------------------------------- | ----------------------------------------------------- |
| `IBMPlexSans-Regular-Latin1.woff2`  | `fonts/split/woff2/IBMPlexSans-Regular-Latin1.woff2`  |
| `IBMPlexSans-Medium-Latin1.woff2`   | `fonts/split/woff2/IBMPlexSans-Medium-Latin1.woff2`   |
| `IBMPlexSans-SemiBold-Latin1.woff2` | `fonts/split/woff2/IBMPlexSans-SemiBold-Latin1.woff2` |
| `IBMPlexSans-Regular-Pi.woff2`      | `fonts/split/woff2/IBMPlexSans-Regular-Pi.woff2`      |
| `IBMPlexSans-Medium-Pi.woff2`       | `fonts/split/woff2/IBMPlexSans-Medium-Pi.woff2`       |
| `IBMPlexSans-SemiBold-Pi.woff2`     | `fonts/split/woff2/IBMPlexSans-SemiBold-Pi.woff2`     |
| `IBMPlexSans-Regular.woff2`         | `fonts/complete/woff2/IBMPlexSans-Regular.woff2`      |
| `IBMPlexSans-Medium.woff2`          | `fonts/complete/woff2/IBMPlexSans-Medium.woff2`       |
| `IBMPlexSans-SemiBold.woff2`        | `fonts/complete/woff2/IBMPlexSans-SemiBold.woff2`     |
| `OFL.txt`                           | `LICENSE.txt`                                         |

The font files say that they are version 3.005 of the face.

Do not use the files of package version 2.0.0 (face version 3.006) without a check. In those files, a
backtick or a `´`, `¨`, `¯` or `¸` after a letter is drawn above that letter.

Do not change a font file. The licence keeps the name "Plex" for the files that nobody changed. Thus
a subset or a conversion cannot use that name.

The app preloads the Latin-1 files. The `Pi` files are the second family: the arrows and the signs
of mathematics, such as `→`, `≤`, `≥` and `≈`, which Latin-1 has not. The complete files are the
third family, for each glyph that the other two have not, such as Greek and Cyrillic.

The package also has each face in other parts. The app does not use them.
