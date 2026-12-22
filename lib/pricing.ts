import { units, type Config, type Home, type Level, type Unit } from "./config.ts";
import { dow, nightsBetween } from "./dates.ts";

export type Rule = { id: number; name: string; date_from: string; date_to: string; home: "both" | Unit; kind: "level" | "price" | "percent" | "amount"; level: Level | null; value: number | null };
export type NightPrice = { date: string; room: number; extra: number; labels: string[] };
export type Quote = { home: Home; nights: NightPrice[]; extraGuests: number; roomPaise: number; extraPaise: number; totalPaise: number; advancePaise: number; gstPct: number };

/** One villa on one night, in rupees and not yet rounded. Newest rule of each kind wins. */
function unitNight(unit: Unit, date: string, cfg: Config, rules: Rule[]) {
  const on = rules.filter((r) => r.date_from <= date && date <= r.date_to && (r.home === "both" || r.home === unit)).sort((a, b) => b.id - a.id);
  const level = on.find((r) => r.kind === "level"), price = on.find((r) => r.kind === "price"), adj = on.find((r) => r.kind === "percent" || r.kind === "amount");
  const weekend = dow(date) === 0 || dow(date) === 6;
  let room = price ? price.value! : cfg.rates[unit][level?.level ?? "regular"][weekend ? 1 : 0], mult = 1;
  if (adj?.kind === "percent") { mult = 1 + adj.value! / 100; room *= mult; }
  if (adj?.kind === "amount") room += adj.value!;
  return { room: Math.max(0, room), mult: Math.max(0, mult), label: adj?.name ?? price?.name ?? null };
}

/** Prices in paise, rounded to the rupee. `extra` is what one extra guest pays. */
export function nightPrice(home: Home, date: string, cfg: Config, rules: Rule[]): NightPrice {
  const parts = units(home).map((u) => unitNight(u, date, cfg, rules));
  const off = home === "farm" ? 1 - cfg.farmDiscount / 100 : 1;
  const r = (n: number) => Math.round(n + 1e-6) * 100;
  return {
    date, room: r(parts.reduce((s, p) => s + p.room, 0) * off),
    extra: r(((cfg.extraGuest * parts.reduce((s, p) => s + p.mult, 0)) / parts.length) * off),
    labels: [...new Set(parts.flatMap((p) => (p.label ? [p.label] : [])))],
  };
}

/** Guests aged 5 and over count; under-5s stay free. */
export function quote(q: { home: Home; checkIn: string; checkOut: string; adults: number; children: number }, cfg: Config, rules: Rule[]): Quote {
  const extraGuests = Math.max(0, q.adults + q.children - cfg.base[q.home]);
  const nights = nightsBetween(q.checkIn, q.checkOut).map((d) => nightPrice(q.home, d, cfg, rules));
  const roomPaise = nights.reduce((s, n) => s + n.room, 0), extraPaise = nights.reduce((s, n) => s + n.extra * extraGuests, 0);
  const totalPaise = roomPaise + extraPaise;
  return { home: q.home, nights, extraGuests, roomPaise, extraPaise, totalPaise, advancePaise: Math.min(totalPaise, Math.ceil((totalPaise * cfg.advance) / 10000) * 100), gstPct: cfg.gst };
}

/** Cancellation terms from the rate card: the share of money paid that FarmFete keeps. */
export function cancelPercent(checkIn: string, now = Date.now()) {
  const hours = (Date.parse(`${checkIn}T12:30:00+05:30`) - now) / 3600e3;
  return hours < 48 ? 100 : hours < 7 * 24 ? 50 : hours < 14 * 24 ? 35 : 10;
}
