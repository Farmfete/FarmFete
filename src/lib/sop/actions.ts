/** The app actions an SOP can offer as buttons. The Owner picks from these in the editor. */
export const SOP_ACTIONS = {
  checkin: { en: "Start check-in", hi: "चेक-इन शुरू करें", needsBooking: true },
  checkout: { en: "Start check-out", hi: "चेक-आउट शुरू करें", needsBooking: true },
  headcount: { en: "Enter actual guests", hi: "असली मेहमान संख्या डालें", needsBooking: true },
  payment: { en: "Collect payment", hi: "पैसा लें", needsBooking: true },
  extra: { en: "Add extras / meals", hi: "अतिरिक्त जोड़ें", needsBooking: true },
  "alert-manager": { en: "Tell the manager", hi: "मैनेजर को बताएँ", needsBooking: false },
  "cash-count": { en: "Count cash", hi: "नकद गिनें", needsBooking: false },
  "incident:DAMAGE": { en: "Report damage", hi: "टूट-फूट दर्ज करें", needsBooking: false },
  "incident:NOISE_RULES": { en: "Record rule violation", hi: "नियम तोड़ना दर्ज करें", needsBooking: false },
  "incident:POWER": { en: "Record power outage", hi: "बिजली बंद दर्ज करें", needsBooking: false },
  "incident:WATER": { en: "Record water outage", hi: "पानी बंद दर्ज करें", needsBooking: false },
  "incident:MEDICAL": { en: "Record medical emergency", hi: "मेडिकल इमरजेंसी दर्ज करें", needsBooking: false },
  "incident:SAFETY": { en: "Record safety issue", hi: "सुरक्षा समस्या दर्ज करें", needsBooking: false },
  "incident:GUEST_COMPLAINT": { en: "Record complaint", hi: "शिकायत दर्ज करें", needsBooking: false },
  "incident:LOST_FOUND": { en: "Record lost & found", hi: "खोया-पाया दर्ज करें", needsBooking: false },
  "incident:OTHER": { en: "Record incident", hi: "घटना दर्ज करें", needsBooking: false },
} as const;
export type SopActionKey = keyof typeof SOP_ACTIONS;
export const isSopAction = (k: string): k is SopActionKey => k in SOP_ACTIONS;

/** Where a button goes. With a booking, it opens that booking's flow; without, the general screen. */
export function sopActionHref(key: SopActionKey, code?: string | null): string {
  const b = code ? `/staff/caretaker/${code}` : "/staff/caretaker";
  if (key.startsWith("incident:")) return `/staff/incidents/new?kind=${key.slice(9)}${code ? `&booking=${code}` : ""}`;
  switch (key) {
    case "checkin": return code ? `${b}/checkin` : b;
    case "checkout": return code ? `${b}/checkout` : b;
    case "headcount": return code ? `${b}/checkin#headcount` : b;
    case "payment": return code ? `${b}/checkin#collect` : b;
    case "extra": return code ? `${b}/extras` : b;
    case "alert-manager": return `/staff/tell-manager${code ? `?booking=${code}` : ""}`;
    case "cash-count": return "/staff/cash#count";
  }
  return b;
}

/** Contextual SOP keys per screen. */
export const SOP_CONTEXT = {
  arrivals: ["guest-early", "guest-late", "same-day-cancel"],
  checkin: ["headcount", "balance-unpaid", "guest-early", "guest-late"],
  inHouse: ["extras-on-the-spot", "noise-rules", "power-water", "medical", "damage"],
  checkout: ["early-checkout", "damage"],
  kitchen: ["extras-on-the-spot", "same-day-cancel", "power-water", "medical"],
  incidents: ["damage", "power-water", "medical", "noise-rules"],
} as const;
