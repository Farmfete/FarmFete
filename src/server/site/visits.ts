// access: public-system — the website's own visit counter (top of the booking funnel). Stores
// one row per browser per day: an anonymous cookie id, where the visit came from, the landing
// page and a page count. No IP, no user agent, nothing personal.
import "server-only";
import { systemPrisma } from "@/lib/db/client";
import { todayLocal } from "@/lib/format/dates";

export type VisitIn = { page?: string; referrer?: string; utm_source?: string; utm_medium?: string; gclid?: string; fbclid?: string; host?: string };

const clean = (v: unknown, max = 80) => (typeof v === "string" ? v.replace(/[^\w\-.:/ ]/g, "").slice(0, max).trim() || undefined : undefined);

/** Where a visit came from: campaign first, then the referring site, else direct. */
export function visitSource(v: VisitIn): { source: string; medium: string | null } {
  const utm = clean(v.utm_source)?.toLowerCase();
  if (utm) return { source: utm, medium: clean(v.utm_medium)?.toLowerCase() ?? null };
  if (v.gclid) return { source: "google", medium: "cpc" };
  let host = "";
  try { host = v.referrer ? new URL(v.referrer).hostname.replace(/^www\./, "").toLowerCase() : ""; } catch { host = ""; }
  if (v.fbclid) return { source: host.includes("instagram") ? "instagram" : "facebook", medium: "social" };
  if (!host || (v.host && host === v.host.replace(/^www\./, ""))) return { source: "direct", medium: null };
  if (/(^|\.)google\./.test(host)) return { source: "google", medium: "organic" };
  if (/(^|\.)bing\.com$|duckduckgo|yahoo\./.test(host)) return { source: host.split(".").slice(-2, -1)[0] ?? host, medium: "organic" };
  if (host.includes("instagram")) return { source: "instagram", medium: "social" };
  if (host.includes("facebook") || host === "fb.com" || host === "l.facebook.com") return { source: "facebook", medium: "social" };
  if (host.includes("whatsapp") || host === "wa.me") return { source: "whatsapp", medium: "social" };
  return { source: host.slice(0, 60), medium: "referral" };
}

export async function recordVisit(visitorId: string, raw: VisitIn, now = new Date()) {
  const db = systemPrisma();
  const p = await db.property.findFirst({ where: { isActive: true }, select: { id: true, organizationId: true, timezone: true }, orderBy: { createdAt: "asc" } });
  if (!p) return;
  const day = new Date(`${todayLocal(p.timezone, now)}T00:00:00Z`);
  const { source, medium } = visitSource(raw);
  await db.siteVisit.upsert({
    where: { propertyId_visitDate_visitorId: { propertyId: p.id, visitDate: day, visitorId } },
    create: { organizationId: p.organizationId, propertyId: p.id, visitDate: day, visitorId, source, medium, landingPath: clean(raw.page, 200) ?? null },
    update: { pages: { increment: 1 } },
    select: { id: true },
  });
}

const hits = new Map<string, number[]>();
/** Page views per connection: generous (120 in 10 minutes), only to stop a flood. */
export function visitLimited(ip: string, now = Date.now()) {
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 10 * 60_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 10_000) hits.clear();
  return recent.length > 120;
}
