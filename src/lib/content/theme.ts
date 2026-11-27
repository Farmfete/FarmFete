/**
 * Website themes: colours and fonts the Owner picks in Admin → Website → Theme. Stored per
 * property (SiteSettings.theme), validated here, applied as CSS variables on the public site
 * (`.site`), so a change shows on the next page load with no code change. A property without
 * a saved theme gets the default (black and white); FarmFete's own is "FarmFete green".
 */
import { z } from "zod";

/** Fonts the site ships (self-hosted, loaded only when a theme uses them). Key → CSS variable. */
export const FONTS = {
  "young-serif": { name: "Young Serif", kind: "serif", variable: "--font-young-serif" },
  fraunces: { name: "Fraunces", kind: "serif", variable: "--font-fraunces" },
  "playfair-display": { name: "Playfair Display", kind: "serif", variable: "--font-playfair" },
  "dm-serif-display": { name: "DM Serif Display", kind: "serif", variable: "--font-dm-serif" },
  "cormorant-garamond": { name: "Cormorant Garamond", kind: "serif", variable: "--font-cormorant" },
  "libre-baskerville": { name: "Libre Baskerville", kind: "serif", variable: "--font-baskerville" },
  lora: { name: "Lora", kind: "serif", variable: "--font-lora" },
  "source-serif": { name: "Source Serif", kind: "serif", variable: "--font-source-serif" },
  hanken: { name: "Hanken Grotesk", kind: "sans", variable: "--font-hanken" },
  manrope: { name: "Manrope", kind: "sans", variable: "--font-manrope" },
  "work-sans": { name: "Work Sans", kind: "sans", variable: "--font-work-sans" },
  karla: { name: "Karla", kind: "sans", variable: "--font-karla" },
  "nunito-sans": { name: "Nunito Sans", kind: "sans", variable: "--font-nunito-sans" },
  system: { name: "Phone's own font", kind: "sans", variable: "" },
} as const;
export type FontKey = keyof typeof FONTS;
const fontKeys = Object.keys(FONTS) as [FontKey, ...FontKey[]];

const hex = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #1f5a3d");

/** What each colour does on the site (labels shown in the theme editor). */
export const COLOUR_ROLES = {
  brand: "Brand colour: page headers, hero band, highlighted sections",
  brandDeep: "Deep brand colour: footer, hover on brand areas",
  background: "Page background",
  text: "Text",
  onBrand: "Text on the brand colour",
  accent: "Accent: small highlights, focus rings, stars",
  soft: "Soft fills and lines",
  buttonBg: "Main buttons: background",
  buttonText: "Main buttons: text",
  buttonAltText: "Outline buttons: text and border",
} as const;
export type ColourRole = keyof typeof COLOUR_ROLES;

export const ThemeSchema = z.object({
  name: z.string().trim().min(1).max(40).default("Custom"),
  colours: z.object(Object.fromEntries(Object.keys(COLOUR_ROLES).map((k) => [k, hex])) as Record<ColourRole, typeof hex>),
  fonts: z.object({ heading: z.enum(fontKeys), subtext: z.enum(fontKeys), body: z.enum(fontKeys) }),
  /** Button and card corners. */
  corners: z.enum(["square", "soft", "round"]).default("round"),
  /** Headings in capitals with spacing, or as written. */
  headingCase: z.enum(["as-written", "uppercase"]).default("as-written"),
});
export type Theme = z.infer<typeof ThemeSchema>;

export const PRESETS: Record<string, Theme> = {
  "black-white": {
    name: "Black and white",
    colours: { brand: "#111111", brandDeep: "#000000", background: "#ffffff", text: "#111111", onBrand: "#ffffff", accent: "#111111", soft: "#e5e5e5", buttonBg: "#111111", buttonText: "#ffffff", buttonAltText: "#111111" },
    fonts: { heading: "playfair-display", subtext: "work-sans", body: "work-sans" },
    corners: "square", headingCase: "as-written",
  },
  "farmfete-green": {
    name: "FarmFete green",
    colours: { brand: "#1f4d2b", brandDeep: "#163a20", background: "#ffffff", text: "#1a1f1b", onBrand: "#ffffff", accent: "#c9a227", soft: "#dfe8dc", buttonBg: "#1f4d2b", buttonText: "#ffffff", buttonAltText: "#1f4d2b" },
    fonts: { heading: "young-serif", subtext: "hanken", body: "hanken" },
    corners: "round", headingCase: "as-written",
  },
  "farmfete-classic": {
    name: "FarmFete classic (ivory)",
    colours: { brand: "#2e5134", brandDeep: "#1d3523", background: "#f5f3e6", text: "#1e2b45", onBrand: "#f5f3e6", accent: "#e8a13a", soft: "#c8d2bf", buttonBg: "#2e5134", buttonText: "#f5f3e6", buttonAltText: "#1e2b45" },
    fonts: { heading: "young-serif", subtext: "hanken", body: "hanken" },
    corners: "round", headingCase: "as-written",
  },
};
export const DEFAULT_PRESET = "black-white";

/** The saved theme, or the default if there is none or it no longer validates. */
export function themeOf(raw: unknown): Theme {
  const r = ThemeSchema.safeParse(raw);
  return r.success ? r.data : PRESETS[DEFAULT_PRESET];
}

const RADIUS = { square: "2px", soft: "8px", round: "999px" } as const;
const fontStack = (k: FontKey, fallback: string) => (FONTS[k].variable ? `var(${FONTS[k].variable}), ${fallback}` : fallback);

/** CSS variables for `.site` (the public site's colour and font tokens read these). */
export function themeVars(t: Theme): Record<string, string> {
  const c = t.colours;
  return {
    "--site-field": c.brand, "--site-canopy": c.brandDeep, "--site-ivory": c.background, "--site-ink": c.text,
    "--site-on-field": c.onBrand, "--site-marigold": c.accent, "--site-haze": c.soft,
    "--site-btn-bg": c.buttonBg, "--site-btn-text": c.buttonText, "--site-btn-alt": c.buttonAltText,
    "--site-radius": RADIUS[t.corners], "--site-card-radius": t.corners === "square" ? "0px" : t.corners === "soft" ? "6px" : "4px",
    "--site-font-heading": fontStack(t.fonts.heading, "Georgia, serif"),
    "--site-font-sub": fontStack(t.fonts.subtext, "ui-sans-serif, system-ui, sans-serif"),
    "--site-font-body": fontStack(t.fonts.body, "ui-sans-serif, system-ui, sans-serif"),
    "--site-heading-case": t.headingCase === "uppercase" ? "uppercase" : "none",
    "--site-heading-tracking": t.headingCase === "uppercase" ? "0.06em" : "-0.01em",
  };
}

/** WCAG contrast ratio of two #rrggbb colours (the editor warns below 4.5:1 for text). */
export function contrast(a: string, b: string): number {
  const lum = (h: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100;
}

/** Pairs that must stay readable, with what they're for. */
export const CONTRAST_PAIRS: [ColourRole, ColourRole, string][] = [
  ["text", "background", "Text on the page"],
  ["onBrand", "brand", "Text on the brand colour"],
  ["buttonText", "buttonBg", "Main button text"],
  ["buttonAltText", "background", "Outline button text"],
  ["onBrand", "brandDeep", "Footer text"],
];
