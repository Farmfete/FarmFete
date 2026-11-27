import "server-only";
import { toE164 } from "@/lib/format/phone";
import type { Sheet } from "./read";

/**
 * What each import accepts. Headers are matched loosely (case, spaces and punctuation ignored,
 * common alternative names), so a sheet exported from Excel, Google Sheets or another booking
 * tool usually works without renaming columns. Every row is checked before anything is written.
 */

export type Kind = "CONTACTS" | "ENQUIRIES" | "BOOKINGS" | "OPENING_BALANCES";
export const KINDS: Kind[] = ["CONTACTS", "ENQUIRIES", "BOOKINGS", "OPENING_BALANCES"];
export const KIND_LABEL: Record<Kind, string> = { CONTACTS: "Clients", ENQUIRIES: "Queries", BOOKINGS: "Bookings", OPENING_BALANCES: "Opening balances" };

export type Column = { key: string; label: string; required?: boolean; aliases?: string[]; example: string; help: string };

export const COLUMNS: Record<Kind, Column[]> = {
  CONTACTS: [
    { key: "name", label: "Name", required: true, aliases: ["guest name", "client", "full name", "customer"], example: "Asha Rao", help: "First and last name" },
    { key: "phone", label: "Phone", required: true, aliases: ["mobile", "phone number", "whatsapp", "contact number"], example: "98200 12345", help: "Indian numbers without +91 are fine; foreign numbers need the country code" },
    { key: "email", label: "Email", aliases: ["email id", "e-mail"], example: "asha@example.com", help: "" },
    { key: "city", label: "City", example: "Mumbai", help: "" },
    { key: "birthday", label: "Birthday", aliases: ["dob", "date of birth"], example: "1988-04-12", help: "Any of 2026-04-12, 12/04/2026, 12-Apr-2026" },
    { key: "anniversary", label: "Anniversary", example: "", help: "" },
    { key: "company", label: "Company", aliases: ["company name", "organisation"], example: "", help: "" },
    { key: "gstin", label: "GSTIN", aliases: ["gst", "gst number"], example: "", help: "For B2B invoices" },
    { key: "tags", label: "Tags", example: "repeat, family", help: "Comma-separated" },
    { key: "notes", label: "Notes", aliases: ["remarks", "comments"], example: "Prefers The Nest", help: "Saved as a note on the client" },
    { key: "ref", label: "Old ID", aliases: ["id", "client id", "reference"], example: "C-0042", help: "Their id in your old sheet (kept for reference)" },
  ],
  ENQUIRIES: [
    { key: "date", label: "Date received", required: true, aliases: ["date", "received", "created", "enquiry date", "query date"], example: "2026-10-03", help: "" },
    { key: "name", label: "Name", required: true, aliases: ["guest name", "client", "customer"], example: "Rohan Mehta", help: "" },
    { key: "phone", label: "Phone", aliases: ["mobile", "whatsapp", "contact number"], example: "+91 98111 22233", help: "Links the query to the client (created if new)" },
    { key: "email", label: "Email", example: "", help: "" },
    { key: "channel", label: "Came from", aliases: ["source", "channel", "lead source", "via"], example: "Instagram", help: "Website, WhatsApp, Phone, Email, Instagram, Walk-in, OTA, Referral" },
    { key: "status", label: "Status", aliases: ["stage"], example: "Lost", help: "New, Contacted, Quoted, Won, Lost" },
    { key: "checkIn", label: "Check-in", aliases: ["arrival", "from"], example: "2026-12-24", help: "" },
    { key: "checkOut", label: "Check-out", aliases: ["departure", "to"], example: "2026-12-26", help: "" },
    { key: "adults", label: "Adults", aliases: ["guests", "pax"], example: "4", help: "" },
    { key: "message", label: "Message", aliases: ["details", "requirement", "notes", "remarks"], example: "Christmas, 2 kids", help: "" },
    { key: "lostReason", label: "Lost reason", aliases: ["reason"], example: "Dates not free", help: "" },
    { key: "ref", label: "Old ID", aliases: ["id", "query id", "reference"], example: "Q-311", help: "" },
  ],
  BOOKINGS: [
    { key: "ref", label: "Booking ref", required: true, aliases: ["booking id", "booking no", "reference", "id", "confirmation"], example: "OLD-1043", help: "Your old reference; used to skip rows already imported" },
    { key: "name", label: "Guest name", required: true, aliases: ["name", "guest", "client", "customer"], example: "Asha Rao", help: "" },
    { key: "phone", label: "Phone", required: true, aliases: ["mobile", "whatsapp", "contact number"], example: "98200 12345", help: "" },
    { key: "email", label: "Email", example: "", help: "" },
    { key: "unit", label: "Home", required: true, aliases: ["unit", "property", "villa", "room", "cottage"], example: "The Nest", help: "As named in FarmFete (Papa's Villa, The Vanity, The Nest, Entire Farm)" },
    { key: "checkIn", label: "Check-in", required: true, aliases: ["arrival", "from", "check in date"], example: "2026-12-24", help: "" },
    { key: "checkOut", label: "Check-out", required: true, aliases: ["departure", "to", "check out date"], example: "2026-12-26", help: "" },
    { key: "adults", label: "Adults", required: true, aliases: ["guests", "pax", "no of guests"], example: "4", help: "" },
    { key: "children", label: "Children's ages", aliases: ["children", "kids", "child ages"], example: "6, 9", help: "Ages, comma-separated" },
    { key: "total", label: "Total (₹)", required: true, aliases: ["amount", "total amount", "booking amount", "price", "total ₹", "total rs"], example: "32000", help: "What the guest pays for the stay, including GST" },
    { key: "gstPct", label: "GST %", aliases: ["gst", "tax %", "gst rate"], example: "5", help: "Included in the total; leave blank or 0 if you don't charge GST" },
    { key: "paid", label: "Paid (₹)", aliases: ["advance", "amount paid", "received", "advance paid"], example: "10000", help: "Received before go-live (for stays still to come)" },
    { key: "mealPlan", label: "Meal plan", aliases: ["meals", "plan"], example: "MAP", help: "EP, CP, MAP or AP: the kitchen plans meals for stays still to come" },
    { key: "status", label: "Status", example: "Confirmed", help: "Confirmed (default) or Cancelled" },
    { key: "source", label: "Booked via", aliases: ["source", "channel", "platform", "ota"], example: "Airbnb", help: "Direct, Phone, WhatsApp, Website, Airbnb, Booking.com, MakeMyTrip, Agoda, Referral, Agent" },
    { key: "notes", label: "Notes", aliases: ["special requests", "remarks", "comments"], example: "Anniversary cake", help: "Saved as the booking's special requests" },
  ],
  OPENING_BALANCES: [
    { key: "account", label: "Account", required: true, aliases: ["account name", "ledger", "account code", "code", "head"], example: "HDFC Bank", help: "The FarmFete account's code or name (Admin → Accounts → Chart)" },
    { key: "debit", label: "Debit (₹)", aliases: ["debit", "dr"], example: "245000", help: "Assets and expenses" },
    { key: "credit", label: "Credit (₹)", aliases: ["credit", "cr"], example: "", help: "Liabilities, capital and income" },
    { key: "note", label: "Note", aliases: ["narration", "remarks"], example: "Balance per bank statement 31 Mar", help: "" },
  ],
};

export const KIND_NOTES: Record<Kind, string[]> = {
  CONTACTS: [
    "One row per client. A row whose phone (or email) is already in FarmFete, or appears twice in the file, is shown as a duplicate and skipped.",
  ],
  ENQUIRIES: [
    "Queries keep their original date, source and status, so the funnel report covers your history.",
    "A query with a phone number is linked to that client (created if new).",
  ],
  BOOKINGS: [
    "Stays that ended before the go-live date come in as history: they count for occupancy, client history and repeat-guest discounts, but their money stays in your old books (it's in the opening balances).",
    "Stays on or after the go-live date come in as confirmed bookings: they take the dates in the calendar, appear for the caretaker and kitchen, and the guest's balance = total − paid.",
    "Advances already received for those stays are entered once, here. Leave them OUT of 'Guest advances' in the opening balances: this import adds them.",
    "A row whose dates clash with a booking or block already in FarmFete (or with another row) is refused, so nothing is double-booked.",
  ],
  OPENING_BALANCES: [
    "Your trial balance on the day before go-live, from your accountant or Tally: one row per account.",
    "Debits must equal credits. Put any difference in 'Opening balance equity' (code 3000) after your accountant agrees it.",
    "Leave out advances on bookings you import (the bookings import adds them), and leave out income and expense accounts if you're starting a new financial year.",
    "Can be done once. To correct it, reverse the opening entry in Admin → Accounts → Journal and import again.",
  ],
};

// ── parsing ──────────────────────────────────────────────────────────────────

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9₹%]/g, "");

/** sheet header → our column key */
export function mapHeaders(kind: Kind, headers: string[]): { map: Record<string, string>; missing: string[] } {
  const map: Record<string, string> = {};
  for (const col of COLUMNS[kind]) {
    const names = [col.label, col.key, ...(col.aliases ?? [])].map(squash);
    const h = headers.find((x) => names.includes(squash(x)) && !Object.values(map).includes(x));
    if (h) map[col.key] = h;
  }
  return { map, missing: COLUMNS[kind].filter((c) => c.required && !map[c.key]).map((c) => c.label) };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** 2026-04-12 · 12/04/2026 · 12-04-26 · 12 Apr 2026 · 12-Apr-2026 (day first, as in India). */
export function parseDate(s: string): string | null {
  const t = s.trim();
  if (!t) return null;
  let y: number, m: number, d: number;
  let r: RegExpMatchArray | null;
  if ((r = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/))) [d, m, y] = [+r[1], +r[2], +r[3] < 100 ? 2000 + +r[3] : +r[3]];
  else if ((r = t.match(/^(\d{1,2})[\s-]([a-z]{3})[a-z]*[\s-,]+(\d{2,4})$/i))) [d, m, y] = [+r[1], MONTHS.indexOf(r[2].toLowerCase()) + 1, +r[3] < 100 ? 2000 + +r[3] : +r[3]];
  else return null;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === iso && y > 1900 && y < 2100 ? iso : null;
}

/** "₹ 32,000.50" → 3200050 paise; blank → null; anything else → NaN */
export function parsePaise(s: string): number | null {
  const t = s.replace(/[₹,\s]|rs\.?|inr/gi, "");
  if (!t) return null;
  if (!/^-?\d+(\.\d{1,2})?$/.test(t)) return Number.NaN;
  return Math.round(Number(t) * 100);
}

const CHANNELS: Record<string, string> = {
  website: "WEBSITE", web: "WEBSITE", whatsapp: "WHATSAPP", wa: "WHATSAPP", phone: "PHONE", call: "PHONE", email: "EMAIL", mail: "EMAIL",
  instagram: "INSTAGRAM", insta: "INSTAGRAM", ig: "INSTAGRAM", walkin: "WALK_IN", ota: "OTA", airbnb: "OTA", bookingcom: "OTA", referral: "REFERRAL", friend: "REFERRAL",
};
export const channelOf = (s: string) => CHANNELS[squash(s)] ?? (s.trim() ? "IMPORT" : "IMPORT");
const ENQ_STATUS: Record<string, string> = { new: "NEW", open: "NEW", contacted: "CONTACTED", followup: "CONTACTED", quoted: "QUOTED", won: "WON", booked: "WON", converted: "WON", lost: "LOST", closed: "LOST", dead: "LOST" };
export const enquiryStatusOf = (s: string) => ENQ_STATUS[squash(s)] ?? (s.trim() ? null : "NEW");
const OTA: Record<string, string> = { airbnb: "AIRBNB", bookingcom: "BOOKING_COM", booking: "BOOKING_COM", makemytrip: "MAKEMYTRIP", mmt: "MAKEMYTRIP", agoda: "AGODA", familyfarms: "FAMILYFARMS" };
const SOURCE: Record<string, string> = { direct: "PHONE", phone: "PHONE", call: "PHONE", whatsapp: "WHATSAPP", website: "WEBSITE", web: "WEBSITE", walkin: "WALK_IN", referral: "REFERRAL", agent: "AGENT" };
export function bookingSourceOf(s: string): { source: string; channel: string } | null {
  const k = squash(s);
  if (!k) return { source: "IMPORT", channel: "DIRECT" };
  if (OTA[k]) return { source: "CHANNEL", channel: OTA[k] };
  if (SOURCE[k]) return { source: SOURCE[k], channel: "DIRECT" };
  return null;
}

export { toE164 };
export type { Sheet };
