import localFont from "next/font/local";

/**
 * Website fonts, self-hosted. Every face is declared (so the Owner can pick any of them in the
 * theme editor without a code change) but none is preloaded: the browser only downloads the
 * faces the active theme actually uses. Keys match src/lib/content/theme.ts FONTS.
 */
export const youngSerif = localFont({ display: "swap", preload: false, src: "../../../node_modules/@fontsource/young-serif/files/young-serif-latin-400-normal.woff2", variable: "--font-young-serif", weight: "400", fallback: ["Georgia", "serif"] });
export const hanken = localFont({ display: "swap", preload: false, src: "../../../node_modules/@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2", variable: "--font-hanken", weight: "100 900", fallback: ["system-ui", "sans-serif"] });
const fraunces = localFont({ display: "swap", preload: false, src: "../../../node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2", variable: "--font-fraunces", weight: "100 900", fallback: ["Georgia", "serif"] });
const playfair = localFont({ display: "swap", preload: false, src: [{ path: "../../../node_modules/@fontsource/playfair-display/files/playfair-display-latin-400-normal.woff2", weight: "400" }, { path: "../../../node_modules/@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff2", weight: "700" }], variable: "--font-playfair", fallback: ["Georgia", "serif"] });
const dmSerif = localFont({ display: "swap", preload: false, src: "../../../node_modules/@fontsource/dm-serif-display/files/dm-serif-display-latin-400-normal.woff2", variable: "--font-dm-serif", weight: "400", fallback: ["Georgia", "serif"] });
const cormorant = localFont({ display: "swap", preload: false, src: [{ path: "../../../node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin-400-normal.woff2", weight: "400" }, { path: "../../../node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin-600-normal.woff2", weight: "600" }], variable: "--font-cormorant", fallback: ["Georgia", "serif"] });
const baskerville = localFont({ display: "swap", preload: false, src: [{ path: "../../../node_modules/@fontsource/libre-baskerville/files/libre-baskerville-latin-400-normal.woff2", weight: "400" }, { path: "../../../node_modules/@fontsource/libre-baskerville/files/libre-baskerville-latin-700-normal.woff2", weight: "700" }], variable: "--font-baskerville", fallback: ["Georgia", "serif"] });
const lora = localFont({ display: "swap", preload: false, src: "../../../node_modules/@fontsource-variable/lora/files/lora-latin-wght-normal.woff2", variable: "--font-lora", weight: "400 700", fallback: ["Georgia", "serif"] });
const sourceSerif = localFont({ display: "swap", preload: false, src: "../../../node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2", variable: "--font-source-serif", weight: "200 900", fallback: ["Georgia", "serif"] });
const manrope = localFont({ display: "swap", preload: false, src: "../../../node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2", variable: "--font-manrope", weight: "200 800", fallback: ["system-ui", "sans-serif"] });
const workSans = localFont({ display: "swap", preload: false, src: "../../../node_modules/@fontsource-variable/work-sans/files/work-sans-latin-wght-normal.woff2", variable: "--font-work-sans", weight: "100 900", fallback: ["system-ui", "sans-serif"] });
const karla = localFont({ display: "swap", preload: false, src: "../../../node_modules/@fontsource-variable/karla/files/karla-latin-wght-normal.woff2", variable: "--font-karla", weight: "200 800", fallback: ["system-ui", "sans-serif"] });
const nunito = localFont({ display: "swap", preload: false, src: "../../../node_modules/@fontsource-variable/nunito-sans/files/nunito-sans-latin-wght-normal.woff2", variable: "--font-nunito-sans", weight: "200 1000", fallback: ["system-ui", "sans-serif"] });

/** Every font's CSS variable, for the site root. */
export const fontVariables = [youngSerif, hanken, fraunces, playfair, dmSerif, cormorant, baskerville, lora, sourceSerif, manrope, workSans, karla, nunito].map((f) => f.variable).join(" ");
