import type { Config, Home } from "./config.ts";
import { niceDate } from "./dates.ts";
import { rs } from "./money.ts";

export type Meal = "lunch" | "tea" | "dinner";
export const MEALS: Meal[] = ["lunch", "tea", "dinner"];
export const MEAL_NAME: Record<Meal, string> = { lunch: "Lunch", tea: "High tea", dinner: "Dinner" };
/** `picks` are "2027-01-05:lunch". `shown` is the total the guest saw, or null when a price wasn't set. */
export type MealChoice = { people: number; picks: string[]; notes: string; shown?: number | null };
export type MealPrices = Pick<Config, "mealLunch" | "mealTea" | "mealDinner">;
/** Price for one person in paise, or null until the owner sets one. */
export const mealPrice = (c: MealPrices, m: Meal) => { const v = m === "lunch" ? c.mealLunch : m === "tea" ? c.mealTea : c.mealDinner; return v > 0 ? Math.round(v * 100) : null; };
export const mealsTotal = (c: MealPrices, v: MealChoice) => v.picks.reduce<number | null>((s, p) => { const x = mealPrice(c, p.split(":")[1] as Meal); return s == null || x == null ? null : s + x * v.people; }, 0);
/** The menu has to reach the kitchen 24 hours before the 12:30 pm check-in. */
export const mealsOpen = (checkIn: string, now = Date.now()) => Date.parse(`${checkIn}T12:30:00+05:30`) - now >= 24 * 3600e3;
export const mostPlates = (max: Config["max"], h: Home) => max[h] + 6;
export function mealsText(c: MealPrices, v: MealChoice) {
  if (!v.picks.length) return "";
  const days = new Map<string, string[]>(); for (const p of [...v.picks].sort()) { const [d, m] = p.split(":"); days.set(d, [...(days.get(d) ?? []), m]); }
  const list = [...days].map(([d, ms]) => `${MEALS.filter((m) => ms.includes(m)).map((m) => MEAL_NAME[m].toLowerCase()).join(", ")} on ${niceDate(d, { day: "numeric", month: "short" })}`).join("; "), t = mealsTotal(c, v);
  return ` Meals for ${v.people}: ${list}${t ? ` (${rs(t)})` : ""}.${v.notes ? ` ${v.notes}` : ""}`;
}
