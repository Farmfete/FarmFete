import "server-only";
import type { Db } from "@/lib/db/scoped";
import { addDays, nightsBetween } from "@/lib/format/dates";
import { escapeHtml, type Vars } from "@/lib/notify/render";
import { stayAccount, currentPolicy } from "@/server/payments/settle";
import { priceTableHtml } from "./email";

/**
 * What messages say, built from the database at the moment the event is dispatched.
 * Two views of a booking: the guest's (with money) and the staff snapshot used to show
 * "what changed" (old vs new) — kitchen copies never carry amounts.
 */

export const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const inr = (p: number) => `₹${Math.round(p / 100).toLocaleString("en-IN")}`;
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Thu 10 Dec" */
export const shortDate = (d: string) => { const x = new Date(`${d}T00:00:00Z`); return `${WD[x.getUTCDay()]} ${x.getUTCDate()} ${MON[x.getUTCMonth()]}`; };
/** "Thu 10 Dec 2026" */
export const longDate = (d: string) => `${shortDate(d)} ${d.slice(0, 4)}`;
export function clock(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h >= 12 ? "pm" : "am"}`;
}
const MEAL = { BREAKFAST: "Breakfast", LUNCH: "Lunch", SNACKS: "Hi-tea", DINNER: "Dinner", BBQ: "Barbecue" } as Record<string, string>;
const DIET = { VEG: "veg", NON_VEG: "non-veg", JAIN: "Jain", VEGAN: "vegan", EGGETARIAN: "eggetarian", UNSPECIFIED: "not chosen" } as Record<string, string>;

export function partyText(adults: number, childAges: number[], pets = 0) {
  const parts = [`${adults} adult${adults === 1 ? "" : "s"}`];
  if (childAges.length) parts.push(`${childAges.length} child${childAges.length === 1 ? "" : "ren"} (${childAges.join(", ")})`);
  if (pets) parts.push(`${pets} pet${pets === 1 ? "" : "s"}`);
  return parts.join(", ");
}

// ── staff snapshot (for "what changed") ─────────────────────────────────────

export type BookingSnapshot = {
  status: string; checkIn: string; checkOut: string; party: string; eta: string | null; mealPlan: string;
  meals: string; diets: string; addOns: string; duePaise: number; hasMeals: boolean; kitchenAddOns: boolean; caretakerAddOns: boolean;
};

export async function bookingSnapshot(db: Db, bookingId: string): Promise<BookingSnapshot> {
  const b = await db.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: {
      status: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true, arrivalEta: true, balanceDuePaise: true,
      quote: { select: { inputs: true } },
      bookingUnits: { select: { mealPlan: { select: { name: true, meals: true } } } },
      bookingGuests: { select: { fullName: true, diet: true, allergyNotes: true }, orderBy: { isPrimary: "desc" } },
      mealServices: { where: { status: { not: "CANCELLED" } }, select: { date: true, mealType: true, dietCounts: true }, orderBy: [{ date: "asc" }, { mealType: "asc" }] },
      folios: { where: { kind: "STAY" }, select: { folioLines: { where: { voidedAt: null, kind: "ADDON" }, select: { description: true, sourceId: true } } } },
    },
  });
  const inputs = ((b.quote?.inputs ?? {}) as { input?: { pets?: number; addOns?: { addOnId: string; quantity: number }[] } }).input ?? {};
  const addOnIds = (inputs.addOns ?? []).map((a) => a.addOnId);
  const flags = addOnIds.length ? await db.addOn.findMany({ where: { id: { in: addOnIds } }, select: { needsKitchen: true, needsCaretaker: true } }) : [];
  const mp = b.bookingUnits[0]?.mealPlan;
  return {
    status: b.status, checkIn: iso(b.checkInDate), checkOut: iso(b.checkOutDate), party: partyText(b.adults, b.childAges, inputs.pets ?? 0),
    eta: b.arrivalEta, mealPlan: mp?.name ?? "Room only",
    meals: b.mealServices.map((m) => `${shortDate(iso(m.date))} ${MEAL[m.mealType]}: ${Object.entries(m.dietCounts as Record<string, number>).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${DIET[k] ?? k}`).join(", ") || "-"}`).join("; "),
    diets: b.bookingGuests.filter((g) => g.diet || g.allergyNotes).map((g) => `${g.fullName}: ${g.diet ? DIET[g.diet] : "-"}${g.allergyNotes ? ` (allergy: ${g.allergyNotes})` : ""}`).join("; "),
    addOns: b.folios.flatMap((f) => f.folioLines.map((l) => l.description)).join(", "),
    duePaise: b.balanceDuePaise, hasMeals: (mp?.meals.length ?? 0) > 0, kitchenAddOns: flags.some((f) => f.needsKitchen), caretakerAddOns: flags.some((f) => f.needsCaretaker),
  };
}

export type Role = "OWNER_ADMIN" | "MANAGER" | "HOUSEKEEPING" | "KITCHEN";
export type Change = { field: string; label: string; from: string; to: string; roles: Role[]; money?: boolean };

/** Old vs new, field by field, with the roles each change matters to. */
export function diffSnapshots(a: BookingSnapshot, b: BookingSnapshot): Change[] {
  const out: Change[] = [];
  const kitchen = (extra = false): Role[] => (a.hasMeals || b.hasMeals || extra ? ["KITCHEN"] : []);
  const add = (field: string, label: string, from: string, to: string, roles: Role[], money = false) => {
    if (from !== to) out.push({ field, label, from: from || "—", to: to || "—", roles: ["MANAGER", ...roles], money });
  };
  if (a.status !== b.status && (b.status === "NO_SHOW" || b.status === "CANCELLED")) {
    out.push({ field: "status", label: "Booking", from: a.status.toLowerCase().replace("_", "-"), to: b.status === "NO_SHOW" ? "NO-SHOW (dates released)" : "CANCELLED", roles: ["MANAGER", "HOUSEKEEPING", ...kitchen()] });
  }
  add("dates", "Dates", `${shortDate(a.checkIn)} → ${shortDate(a.checkOut)}`, `${shortDate(b.checkIn)} → ${shortDate(b.checkOut)}`, ["HOUSEKEEPING", ...kitchen()]);
  add("guests", "Guests", a.party, b.party, ["HOUSEKEEPING", ...kitchen()]);
  add("eta", "Arrival time", a.eta ? clock(a.eta) : "", b.eta ? clock(b.eta) : "", ["HOUSEKEEPING"]);
  add("meal_plan", "Meal plan", a.mealPlan, b.mealPlan, ["KITCHEN"]);
  add("meals", "Meals", a.meals, b.meals, ["KITCHEN"]);
  add("diets", "Dietary needs", a.diets, b.diets, ["KITCHEN"]);
  add("addons", "Add-ons", a.addOns, b.addOns, [...(a.caretakerAddOns || b.caretakerAddOns ? (["HOUSEKEEPING"] as Role[]) : []), ...(a.kitchenAddOns || b.kitchenAddOns ? (["KITCHEN"] as Role[]) : [])]);
  add("due", "Amount due", inr(a.duePaise), inr(b.duePaise), ["HOUSEKEEPING"], true);
  return out;
}

export function changesText(changes: Change[]): string {
  return changes.map((c) => `${c.label}: ${c.from} → ${c.to}`).join("\n");
}

/** "15 or more days before check-in: full refund; 7–14 days: 50%; under 7 days: no refund" */
export function tierText(tiers: { daysBefore: number; refundPercent: number }[]): string {
  const t = [...tiers].sort((a, b) => b.daysBefore - a.daysBefore);
  const pct = (p: number) => (p >= 100 ? "full refund" : p <= 0 ? "no refund" : `${p}% refund`);
  return t.map((x, i) => {
    const upper = i > 0 ? t[i - 1].daysBefore - 1 : null;
    if (i === 0) return `${x.daysBefore} or more days before check-in: ${pct(x.refundPercent)}`;
    if (x.daysBefore === 0) return `under ${t[i - 1].daysBefore} days: ${pct(x.refundPercent)}`;
    return `${x.daysBefore}–${upper} days: ${pct(x.refundPercent)}`;
  }).join("; ");
}

// ── guest view ──────────────────────────────────────────────────────────────

export async function guestInfoFor(db: Db, propertyId: string) {
  return db.guestInfo.findUnique({ where: { propertyId } });
}

/** Every variable a guest message about this booking can use. */
export async function bookingVars(db: Db, bookingId: string): Promise<Vars & { _contactId: string; _email: string | null; _phone: string | null; _firstName: string }> {
  const b = await db.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: {
      id: true, code: true, propertyId: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true, paymentPlan: true, preArrivalSubmittedAt: true,
      contact: { select: { id: true, firstName: true, email: true, phoneE164: true } },
      property: { select: { name: true, checkInTime: true, checkOutTime: true, mapUrl: true, preArrivalOpensDays: true, phone: true, timezone: true } },
      bookingUnits: { select: { unitId: true, unit: { select: { name: true } }, mealPlan: { select: { name: true } } } },
      quote: { select: { inputs: true } },
      folios: { where: { kind: "STAY" }, select: { folioLines: { where: { voidedAt: null }, select: { kind: true, description: true, amountPaise: true, taxPaise: true, taxRateBp: true } } } },
      paymentIntents: { where: { kind: "BALANCE", shortUrl: { not: null }, status: { in: ["CREATED", "PENDING"] } }, select: { shortUrl: true }, orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  const acct = await stayAccount(db, bookingId);
  const info = await guestInfoFor(db, b.propertyId);
  const cancel = await currentPolicy(db, b.propertyId, "CANCELLATION");
  const rules = await currentPolicy(db, b.propertyId, "HOUSE_RULES");
  const lines = b.folios.flatMap((f) => f.folioLines);
  const pets = (((b.quote?.inputs ?? {}) as { input?: { pets?: number } }).input?.pets) ?? 0;
  const checkIn = iso(b.checkInDate);
  const checkOut = iso(b.checkOutDate);
  const portal = `${siteUrl()}/guest/b/${b.code}`;
  const taxByRate = new Map<number, number>();
  for (const l of lines) if (l.taxPaise) taxByRate.set(l.taxRateBp, (taxByRate.get(l.taxRateBp) ?? 0) + l.taxPaise);
  const tableRows = [
    ...lines.map((l) => ({ label: l.description, amount: inr(l.amountPaise) })),
    ...[...taxByRate].map(([bp, t]) => ({ label: `GST ${bp / 100}%`, amount: inr(t), muted: true })),
    { label: "Total", amount: inr(acct.duePaise), strong: true },
    { label: "Paid", amount: inr(acct.netPaidPaise), muted: true },
    ...(acct.balancePaise > 0 ? [{ label: "Balance due", amount: inr(acct.balancePaise), strong: true }] : []),
  ];
  const tiers = ((cancel?.rules ?? {}) as { tiers?: { daysBefore: number; refundPercent: number }[] }).tiers ?? [];
  const policySummary = tiers.length ? `${tierText(tiers)}${cancel?.status !== "APPROVED" ? " (being finalised; our manager confirms every cancellation)" : ""}` : "See our cancellation policy on the website.";
  const unit = b.bookingUnits[0];
  const due = acct.balancePaise > 0 ? inr(acct.balancePaise) : "";
  const formPending = !b.preArrivalSubmittedAt;
  return {
    _contactId: b.contact.id, _email: b.contact.email, _phone: b.contact.phoneE164, _firstName: b.contact.firstName,
    guest_name: b.contact.firstName, property_name: b.property.name, booking_code: b.code,
    checkin_date: longDate(checkIn), checkout_date: longDate(checkOut), checkin_time: clock(b.property.checkInTime), checkout_time: clock(b.property.checkOutTime),
    nights: nightsBetween(checkIn, checkOut), units: b.bookingUnits.map((u) => u.unit.name).join(", "), guests: partyText(b.adults, b.childAges, pets),
    addons: lines.filter((l) => l.kind === "ADDON").map((l) => l.description).join(", "), meals: unit?.mealPlan?.name ?? "Room only",
    // raw text for the plain-text email and WhatsApp; escaped only in the HTML table
    price_table: { text: tableRows.map((r) => `${r.label}: ${r.amount}`).join("\n"), html: priceTableHtml(tableRows.map((r) => ({ ...r, label: escapeHtml(r.label) }))) },
    total: inr(acct.duePaise), paid: inr(acct.netPaidPaise), due,
    pay_link: b.paymentIntents[0]?.shortUrl ?? portal, portal_link: portal,
    form_link: `${portal}/arrival`, form_opens_on: longDate(addDays(checkIn, -b.property.preArrivalOpensDays)), form_pending: formPending ? "yes" : "",
    pending_items: [due ? `balance ${due}` : null, formPending ? "arrival form" : null].filter(Boolean).join(" and "),
    policy_summary: policySummary, house_rules: rules?.body ?? "",
    maps_link: b.property.mapUrl ?? "", directions: info?.directions ?? "",
    caretaker_name: info?.caretakerName ?? "our caretaker", caretaker_phone: info?.caretakerPhone ?? b.property.phone,
    what_to_carry: info?.whatToCarry ?? "", wifi_name: info?.wifiName ?? "", wifi_password: info?.wifiPassword ?? "",
    emergency_contacts: info?.emergencyContacts ?? `FarmFete: ${b.property.phone}`,
    review_link: `${portal}/review`, rebook_link: `${siteUrl()}/book?${new URLSearchParams({ unit: unit?.unitId ?? "", adults: String(b.adults), children: b.childAges.join(",") })}`,
    offer_code: info?.rebookPromoCode ?? "",
  };
}

/** Staff copy of a booking (kitchen: no money). */
export async function staffBookingVars(db: Db, bookingId: string) {
  const b = await db.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: { code: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true, contact: { select: { firstName: true, lastName: true } }, bookingUnits: { select: { unit: { select: { name: true } }, mealPlan: { select: { name: true } } } }, folios: { where: { kind: "STAY" }, select: { folioLines: { where: { voidedAt: null, kind: "ADDON" }, select: { description: true } } } }, quote: { select: { inputs: true } } },
  });
  const pets = (((b.quote?.inputs ?? {}) as { input?: { pets?: number } }).input?.pets) ?? 0;
  return {
    booking_code: b.code, guest_name: [b.contact.firstName, b.contact.lastName].filter(Boolean).join(" "), units: b.bookingUnits.map((u) => u.unit.name).join(", "),
    checkin_date: shortDate(iso(b.checkInDate)), checkout_date: shortDate(iso(b.checkOutDate)), guests: partyText(b.adults, b.childAges, pets),
    meals: b.bookingUnits[0]?.mealPlan?.name ?? "Room only", addons: b.folios.flatMap((f) => f.folioLines.map((l) => l.description)).join(", "),
  };
}
