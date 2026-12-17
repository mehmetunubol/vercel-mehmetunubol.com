import localFont from "next/font/local";

// Fonts are vendored (from @fontsource, SIL OFL — see fonts/OFL.txt) instead of
// next/font/google so the build never depends on fetching Google Fonts.
//
// Each family comes in two subset files. The "latin" files have no ğ Ğ ş Ş İ,
// so the "latin-ext" files are loaded as a separate family limited to the
// latin-ext unicode range and listed first in the font stack (see the
// `--font-sans`/`--font-mono` tokens in globals.css). The browser only fetches
// them when a page actually uses one of those characters. (next/font needs
// literal options, so the fontsource latin-ext range is written out twice.) Their automatic
// fallback is off: an un-ranged fallback face first in the stack would catch
// every character before the main family.

export const plexSans = localFont({
  variable: "--font-sans-app",
  src: [
    { path: "./fonts/ibm-plex-sans-latin-wght-normal.woff2", weight: "100 700", style: "normal" },
  ],
  display: "swap",
});

export const plexSansExt = localFont({
  variable: "--font-sans-app-ext",
  src: [
    {
      path: "./fonts/ibm-plex-sans-latin-ext-wght-normal.woff2",
      weight: "100 700",
      style: "normal",
    },
  ],
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF",
    },
  ],
  adjustFontFallback: false,
  preload: false,
  display: "swap",
});

export const plexMono = localFont({
  variable: "--font-mono-app",
  src: [
    { path: "./fonts/ibm-plex-mono-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/ibm-plex-mono-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/ibm-plex-mono-latin-600-normal.woff2", weight: "600", style: "normal" },
  ],
  display: "swap",
});

export const plexMonoExt = localFont({
  variable: "--font-mono-app-ext",
  src: [
    { path: "./fonts/ibm-plex-mono-latin-ext-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/ibm-plex-mono-latin-ext-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/ibm-plex-mono-latin-ext-600-normal.woff2", weight: "600", style: "normal" },
  ],
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF",
    },
  ],
  adjustFontFallback: false,
  preload: false,
  display: "swap",
});

export const fontVariables = [plexSans, plexSansExt, plexMono, plexMonoExt]
  .map((font) => font.variable)
  .join(" ");
