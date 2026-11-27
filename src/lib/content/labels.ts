/**
 * Short website text the Owner can change in Admin → Website → Buttons & menu: menu items,
 * button text and small messages. Defaults live here; SiteSettings.labels stores only the
 * changed ones. `{name}`-style placeholders are filled in by the page (shown in the editor).
 */
export type LabelDef = { key: string; group: string; label: string; default: string; vars?: string[] };

const L = (group: string) => (key: string, label: string, d: string, vars?: string[]): LabelDef => ({ key, group, label, default: d, vars });
const menu = L("Menu");
const btn = L("Buttons");
const book = L("Booking");
const msg = L("Messages");

export const LABELS: LabelDef[] = [
  menu("nav.stay", "Menu: homes page", "Stay"),
  menu("nav.experiences", "Menu: experiences", "Experiences"),
  menu("nav.events", "Menu: events", "Events"),
  menu("nav.gallery", "Menu: gallery", "Gallery"),
  menu("nav.reviews", "Menu: reviews", "Reviews"),
  menu("nav.location", "Menu: location", "Location"),
  menu("nav.contact", "Menu: contact", "Contact"),
  menu("nav.faqs", "Menu: FAQs", "FAQs"),
  menu("nav.menu", "Phone menu button", "Menu"),

  btn("cta.header", "Header button", "Check availability"),
  btn("cta.heroPrimary", "Hero: main button", "Check dates"),
  btn("cta.heroSecondary", "Hero: second button", "See the homes"),
  btn("cta.seeHome", "Homes: open a home", "See {name}", ["name"]),
  btn("cta.checkDates", "Homes: check dates", "Check dates"),
  btn("cta.bookHome", "A home's page: book button", "Book {name}", ["name"]),
  btn("cta.experience", "Experiences: open one", "Find out more"),
  btn("cta.event", "Events: open one", "Plan this event"),
  btn("cta.eventsEnquire", "Events: enquiry button", "Tell us about your event"),
  btn("cta.whatsapp", "WhatsApp button", "Message us on WhatsApp"),
  btn("cta.enquire", "Enquiry form: send", "Send enquiry"),
  btn("cta.request", "Booking request: send", "Request these dates"),
  btn("cta.bookDates", "Nights: book a home", "Book these dates"),
  btn("cta.allReviews", "Reviews: see all", "Read all reviews"),
  btn("cta.allFaqs", "FAQs: see all", "All questions"),
  btn("cta.directions", "Location: directions", "Get directions"),

  book("book.title", "Booking page heading", "Book your stay"),
  book("book.continue", "Booking: next step", "Continue"),
  book("book.sendCode", "Booking: send OTP", "Send code"),
  book("book.verify", "Booking: check OTP", "Verify"),
  book("book.toPayment", "Booking: go to payment", "Continue to payment"),
  book("book.pay", "Booking: pay button", "Pay {amount} securely", ["amount"]),
  book("book.homesAvailable", "Booking: homes list heading", "Homes available for your dates"),
  book("book.nothingAvailable", "Booking: nothing available", "Nothing is available for those dates"),
  book("book.payAdvance", "Booking: advance option", "Pay {percent}% now", ["percent"]),
  book("book.payFull", "Booking: full payment option", "Pay in full"),

  msg("nights.available", "Nights: homes found", "{count} {options} available for your group.", ["count", "options"]),
  msg("nights.none", "Nights: nothing available", "Nothing is available for the whole stay. Try other nights, or ask us on WhatsApp."),
  msg("nights.option", "Nights: one option", "option"),
  msg("nights.options", "Nights: several options", "options"),
  msg("price.from", "Price: from", "From {price} a night", ["price"]),
  msg("price.perNight", "Price: per night", "per night"),
  msg("price.beforeGst", "Price: GST note", "before GST"),
];

export const LABEL_KEYS = new Set(LABELS.map((l) => l.key));
const DEFAULTS = Object.fromEntries(LABELS.map((l) => [l.key, l.default])) as Record<string, string>;

/** Saved overrides merged over the defaults; unknown keys and empty values are ignored. */
export function labelsOf(raw: unknown): Record<string, string> {
  const out = { ...DEFAULTS };
  if (raw && typeof raw === "object") for (const [k, v] of Object.entries(raw)) if (LABEL_KEYS.has(k) && typeof v === "string" && v.trim()) out[k] = v.trim().slice(0, 120);
  return out;
}

/** A label with its {placeholders} filled. */
export function t(labels: Record<string, string>, key: string, vars: Record<string, string | number> = {}): string {
  const s = labels[key] ?? DEFAULTS[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, v) => (v in vars ? String(vars[v]) : `{${v}}`));
}
