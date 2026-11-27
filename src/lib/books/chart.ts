/**
 * The FarmFete chart of accounts. Seeded for every legal entity and topped up at run time
 * (`ensureChart`), so posting rules can always find their accounts by `key`. The Owner can
 * rename accounts, add more, and switch off ones never used; keys and types stay fixed.
 */
export type AccountType = "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";

export type ChartAccount = {
  key: string;
  code: string;
  name: string;
  type: AccountType;
  subtype: string;
  /** Who holds the cash: the Owner or the caretaker (seed and setup assign the person). */
  custodian?: "owner" | "caretaker" | "manager";
  costBehaviour?: "FIXED" | "VARIABLE";
};

const a = (key: string, code: string, name: string, type: AccountType, subtype: string, extra: Partial<ChartAccount> = {}): ChartAccount => ({ key, code, name, type, subtype, ...extra });

export const CHART: ChartAccount[] = [
  // assets
  a("cash_owner", "1010", "Cash with owner", "ASSET", "CASH", { custodian: "owner" }),
  a("cash_property", "1011", "Cash at property", "ASSET", "CASH", { custodian: "caretaker" }),
  // The manager's cash box: caretakers hand cash here; the manager confirms receipt (ADR-0014).
  a("cash_manager", "1012", "Cash with manager", "ASSET", "CASH", { custodian: "manager" }),
  a("bank_hdfc", "1020", "HDFC Bank", "ASSET", "BANK"),
  a("bank_sbi", "1021", "SBI", "ASSET", "BANK"),
  a("razorpay", "1030", "Razorpay settlement", "ASSET", "GATEWAY_CLEARING"),
  a("ota_receivable", "1040", "OTA receivables", "ASSET", "CHANNEL_RECEIVABLE"),
  a("fixed_assets", "1500", "Fixed assets", "ASSET", "FIXED_ASSET"),
  a("acc_depreciation", "1590", "Accumulated depreciation", "ASSET", "ACCUMULATED_DEPRECIATION"),
  // liabilities
  a("guest_advances", "2010", "Guest advances", "LIABILITY", "GUEST_ADVANCE"),
  a("gst_payable", "2015", "GST payable", "LIABILITY", "OUTPUT_TAX"),
  a("deposits", "2030", "Security deposits held", "LIABILITY", "SECURITY_DEPOSIT"),
  a("staff_payable", "2040", "Staff payables", "LIABILITY", "STAFF_PAYABLE"),
  a("payables", "2050", "Suppliers payable", "LIABILITY", "ACCOUNTS_PAYABLE"),
  // equity
  a("opening_equity", "3000", "Opening balance equity", "EQUITY", "CAPITAL"), // the other side of the go-live opening balances and imported advances
  a("capital", "3010", "Owner's capital", "EQUITY", "CAPITAL"),
  a("drawings", "3020", "Owner's drawings", "EQUITY", "DRAWINGS"),
  a("retained_earnings", "3090", "Retained earnings", "EQUITY", "RETAINED_EARNINGS"),
  // income
  a("rev_stay", "4010", "Room / stay revenue", "INCOME", "ACCOMMODATION_REVENUE"),
  a("rev_day", "4020", "Day-picnic revenue", "INCOME", "OTHER_REVENUE"),
  a("rev_event", "4025", "Event revenue", "INCOME", "EVENT_REVENUE"),
  a("rev_fnb", "4030", "F&B revenue", "INCOME", "FOOD_REVENUE"),
  a("rev_addon", "4040", "Add-on revenue", "INCOME", "OTHER_REVENUE"),
  a("rev_extra_guest", "4045", "Extra-guest charges", "INCOME", "ACCOMMODATION_REVENUE"),
  a("rev_cancellation", "4050", "Cancellation retention", "INCOME", "OTHER_REVENUE"),
  a("rev_other", "4090", "Other income", "INCOME", "OTHER_REVENUE"),
  // direct costs
  a("fnb_purchases", "5010", "F&B purchases", "EXPENSE", "DIRECT_COST", { costBehaviour: "VARIABLE" }),
  a("ota_commission", "5020", "OTA commissions", "EXPENSE", "CHANNEL_COMMISSION", { costBehaviour: "VARIABLE" }),
  a("gateway_fees", "5030", "Payment gateway fees", "EXPENSE", "GATEWAY_FEES", { costBehaviour: "VARIABLE" }),
  a("event_vendors", "5040", "Event vendor costs", "EXPENSE", "DIRECT_COST", { costBehaviour: "VARIABLE" }),
  a("guest_amenities", "5050", "Guest amenities", "EXPENSE", "DIRECT_COST", { costBehaviour: "VARIABLE" }),
  a("laundry", "5060", "Laundry", "EXPENSE", "DIRECT_COST", { costBehaviour: "VARIABLE" }),
  // operating expenses
  a("salaries", "6010", "Salaries & wages", "EXPENSE", "STAFF_COST", { costBehaviour: "FIXED" }),
  a("electricity", "6020", "Electricity", "EXPENSE", "OPERATING_EXPENSE", { costBehaviour: "VARIABLE" }),
  a("water", "6030", "Water", "EXPENSE", "OPERATING_EXPENSE", { costBehaviour: "VARIABLE" }),
  a("diesel", "6035", "Diesel / generator", "EXPENSE", "OPERATING_EXPENSE", { costBehaviour: "VARIABLE" }),
  a("repairs", "6040", "Repairs & maintenance", "EXPENSE", "OPERATING_EXPENSE", { costBehaviour: "VARIABLE" }),
  a("housekeeping", "6050", "Housekeeping supplies", "EXPENSE", "OPERATING_EXPENSE", { costBehaviour: "VARIABLE" }),
  a("marketing", "6060", "Marketing", "EXPENSE", "OPERATING_EXPENSE", { costBehaviour: "FIXED" }),
  a("software", "6070", "Software", "EXPENSE", "OPERATING_EXPENSE", { costBehaviour: "FIXED" }),
  a("insurance", "6080", "Insurance", "EXPENSE", "OPERATING_EXPENSE", { costBehaviour: "FIXED" }),
  a("property_tax", "6090", "Property tax", "EXPENSE", "OPERATING_EXPENSE", { costBehaviour: "FIXED" }),
  a("misc", "6990", "Misc. (incl. cash over / short)", "EXPENSE", "OPERATING_EXPENSE"),
  // below EBITDA
  a("depreciation", "7010", "Depreciation", "EXPENSE", "DEPRECIATION", { costBehaviour: "FIXED" }),
];

export const CHART_BY_KEY = Object.fromEntries(CHART.map((c) => [c.key, c])) as Record<string, ChartAccount>;

/** P&L sections, by account subtype. */
export const DIRECT_SUBTYPES = ["DIRECT_COST", "CHANNEL_COMMISSION", "GATEWAY_FEES"] as const;
export const BELOW_EBITDA_SUBTYPES = ["DEPRECIATION", "INTEREST"] as const;
/** Money the business holds: what the cash-flow statement and cash closing work on. */
export const CASH_SUBTYPES = ["CASH", "BANK", "GATEWAY_CLEARING"] as const;

export type PnlSection = "revenue" | "direct" | "operating" | "below";
export function pnlSection(type: string, subtype: string): PnlSection | null {
  if (type === "INCOME") return "revenue";
  if (type !== "EXPENSE") return null;
  if ((DIRECT_SUBTYPES as readonly string[]).includes(subtype)) return "direct";
  if ((BELOW_EBITDA_SUBTYPES as readonly string[]).includes(subtype)) return "below";
  return "operating";
}

/**
 * Which income head a bill line earns, from its kind. Day-picnic stays (DAY_EVENT bookings)
 * earn day-picnic revenue for the "accommodation" part.
 */
export function incomeKeyFor(lineKind: string, bookingKind: "STAY" | "DAY_EVENT"): string {
  switch (lineKind) {
    case "MEAL":
    case "ALA_CARTE": return "rev_fnb";
    case "ADDON": return "rev_addon";
    case "EVENT": return "rev_event";
    case "EXTRA_GUEST": return "rev_extra_guest";
    case "CANCELLATION_FEE": return "rev_cancellation";
    case "DAMAGE": return "rev_other";
    default: return bookingKind === "DAY_EVENT" ? "rev_day" : "rev_stay"; // ACCOMMODATION, early / late, discount, adjustment
  }
}

/** Default OTA commission (basis points of the stay before tax) until the Owner sets their own. */
export const DEFAULT_OTA_COMMISSION_BP: Record<string, number> = { AIRBNB: 1500, BOOKING_COM: 1800, MAKEMYTRIP: 2000, AGODA: 1800, FAMILYFARMS: 1500, OTHER: 1500 };
