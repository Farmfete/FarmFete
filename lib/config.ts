export type Home = "papa" | "nest" | "farm";
export type Unit = "papa" | "nest";
export type Level = "regular" | "high" | "peak";
export const HOMES: Home[] = ["papa", "nest", "farm"];
export const HOME_NAME: Record<Home, string> = { papa: "Papa’s Villa", nest: "The Nest", farm: "Entire Farm" };
export const units = (h: Home): Unit[] => (h === "farm" ? ["papa", "nest"] : [h]);
export const LEVELS: Level[] = ["regular", "high", "peak"];
export const LEVEL_NAME: Record<Level, string> = { regular: "Regular", high: "High", peak: "Peak" };

/** Everything the owner can change on the Settings page. Rupees, not paise. */
export const DEFAULT_CONFIG = {
  rates: { // [Mon–Fri, Sat–Sun], from the October 2026 rate card
    papa: { regular: [17425, 20500], high: [21500, 25000], peak: [23375, 27500] },
    nest: { regular: [10625, 12500], high: [12750, 15000], peak: [14025, 16500] },
  } as Record<Unit, Record<Level, [number, number]>>,
  base: { papa: 6, nest: 2, farm: 8 } as Record<Home, number>,
  max: { papa: 12, nest: 3, farm: 15 } as Record<Home, number>,
  extraGuest: 1500, farmDiscount: 10, gst: 5, advance: 50, holdMinutes: 15,
  mealLunch: 0, mealTea: 0, mealDinner: 0, // a person, GST included; 0 means the charge is given on request
  businessName: "", gstin: "", businessAddress: "Near Kurud Dam, Kurud, Raipur, Chhattisgarh", sac: "",
  openingDate: "", openingCash: 0, openingBank: 0, notifyEmail: "",
};
export type Config = typeof DEFAULT_CONFIG;
export const EXPENSE_CATEGORIES = ["Kitchen and groceries", "Staff salaries", "Casual labour", "Housekeeping and laundry", "Electricity and water", "Diesel and gas", "Repairs and maintenance", "Garden and pools", "Marketing", "Professional fees", "Renovation", "Other"];
export const SOURCES: Record<string, string> = { website: "Website", phone: "Phone", whatsapp: "WhatsApp", walkin: "Walk-in", referral: "Referral", ota: "Travel site" };
export const STATUS: Record<string, string> = { hold: "Awaiting payment", confirmed: "Confirmed", checked_out: "Checked out", cancelled: "Cancelled", expired: "Payment not completed", review: "Paid, dates taken" };
