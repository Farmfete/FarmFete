/**
 * Marketing attribution: where a visitor came from. Captured by the proxy on the landing
 * request (first touch, kept 90 days; last touch, replaced by every new campaign visit) and
 * stored on every enquiry and booking. No personal data: just campaign parameters, the
 * referring site and the landing page.
 */
export const FIRST_TOUCH = "ff_ft";
export const LAST_TOUCH = "ff_lt";
export const TOUCH_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"] as const;

export type Touch = Partial<Record<(typeof TOUCH_KEYS)[number], string>> & { referrer?: string; landing?: string; at?: string };
export type Attribution = { firstTouch: Touch | null; lastTouch: Touch | null };

const clean = (v: string | null | undefined, max = 200) => (v ? v.replace(/[^\w\-.~:/?=&%+@ ]/g, "").slice(0, max) : undefined);

/** A touch from this request, or null when it carries no campaign and no outside referrer. */
export function touchFrom(url: URL, referrer: string | null, now = new Date()): Touch | null {
  const t: Touch = {};
  for (const k of TOUCH_KEYS) {
    const v = clean(url.searchParams.get(k));
    if (v) t[k] = v;
  }
  let ref: string | undefined;
  if (referrer) {
    try {
      const r = new URL(referrer);
      if (r.host !== url.host) ref = clean(`${r.protocol}//${r.host}${r.pathname}`, 300);
    } catch {
      /* not a URL */
    }
  }
  const hasCampaign = Object.keys(t).length > 0;
  if (!hasCampaign && !ref) return null;
  if (ref) t.referrer = ref;
  t.landing = clean(url.pathname, 200);
  t.at = now.toISOString();
  return t;
}

export const encodeTouch = (t: Touch) => encodeURIComponent(JSON.stringify(t));

export function decodeTouch(v: string | undefined | null): Touch | null {
  if (!v) return null;
  try {
    const o = JSON.parse(decodeURIComponent(v));
    if (!o || typeof o !== "object") return null;
    const out: Touch = {};
    for (const k of [...TOUCH_KEYS, "referrer", "landing", "at"] as const) if (typeof o[k] === "string") out[k] = clean(o[k], 300);
    return out;
  } catch {
    return null;
  }
}

/** Reads both touches from a cookie getter (route handlers, server actions). */
export function readAttribution(get: (name: string) => string | undefined): Attribution | null {
  const firstTouch = decodeTouch(get(FIRST_TOUCH));
  const lastTouch = decodeTouch(get(LAST_TOUCH));
  return firstTouch || lastTouch ? { firstTouch, lastTouch } : null;
}

/** "google / cpc", "instagram.com", "direct": the one-line label shown to staff. */
export function sourceLabel(a: Attribution | null | undefined): string {
  const t = a?.lastTouch ?? a?.firstTouch;
  if (!t) return "direct";
  if (t.utm_source) return [t.utm_source, t.utm_medium].filter(Boolean).join(" / ");
  if (t.gclid) return "google / cpc";
  if (t.fbclid) return "meta / paid";
  if (t.referrer) {
    try { return new URL(t.referrer).host.replace(/^www\./, ""); } catch { return "referral"; }
  }
  return "direct";
}
