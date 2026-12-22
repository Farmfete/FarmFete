export type MealKey = "lunch" | "tea" | "dinner" | "breakfast";
export const MEAL_KEYS: MealKey[] = ["lunch", "tea", "dinner", "breakfast"];
export const MEAL_LABEL: Record<MealKey, string> = { lunch: "Lunch", tea: "High tea", dinner: "Dinner", breakfast: "Breakfast" };
export type Dish = { name: string; price: number | null; text: string; kind: string };
export type Dishes = Partial<Record<MealKey, string[]>>;
export type ByKind = Record<string, string[]>;
type Slot = { label: string; n: number; kinds: string[] };
/** The set-meal format from the printed menu, page 3. */
export const SLOTS: Record<MealKey, Slot[]> = {
  lunch: [{ label: "Beverage", n: 1, kinds: ["beverage"] }, { label: "Soup or appetizer", n: 1, kinds: ["soup", "appetizer", "light bite"] }, { label: "Salad", n: 1, kinds: ["salad"] }, { label: "Add-on side", n: 1, kinds: ["side"] }, { label: "Main course", n: 2, kinds: ["main course"] }, { label: "Dal", n: 1, kinds: ["dal"] }, { label: "Bread", n: 1, kinds: ["bread"] }, { label: "Rice", n: 1, kinds: ["rice"] }],
  tea: [{ label: "Light bites", n: 2, kinds: ["light bite"] }, { label: "Beverages", n: 2, kinds: ["beverage"] }],
  dinner: [{ label: "Beverage", n: 1, kinds: ["beverage"] }, { label: "Soup", n: 1, kinds: ["soup"] }, { label: "Salad", n: 1, kinds: ["salad"] }, { label: "Add-on side", n: 1, kinds: ["side"] }, { label: "Appetizers", n: 2, kinds: ["appetizer", "light bite"] }, { label: "Main course", n: 2, kinds: ["main course"] }, { label: "Dal", n: 1, kinds: ["dal"] }, { label: "Bread", n: 1, kinds: ["bread"] }, { label: "Rice", n: 1, kinds: ["rice"] }],
  breakfast: [{ label: "Beverage", n: 1, kinds: ["beverage"] }, { label: "Paratha", n: 1, kinds: ["paratha"] }, { label: "Breakfast dishes", n: 2, kinds: ["breakfast dish"] }],
};
export const ALSO: Partial<Record<MealKey, string>> = { lunch: "The day’s sweet with ice cream is included.", dinner: "The day’s sweet with ice cream is included.", breakfast: "Fresh fruits are included." };
export const parseMenu = (t: string): [string, Dish[]][] => t.split(/\r?\n\s*\r?\n/).map((b) => b.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)).filter((l) => l.length > 1).map(([h, ...ls]) => [h, ls.map((l) => { const [name, price = "", text = "", kind = ""] = l.split("|").map((x) => x.trim()), p = Number(price.replace(/[₹,\s]|\/-/g, "")); return { name, price: p > 0 ? p : null, text, kind: kind.toLowerCase() }; }).filter((d) => d.name)]);
export const byKind = (menu: [string, Dish[]][]): ByKind => { const o: ByKind = {}; for (const [, ds] of menu) for (const d of ds) if (d.kind) (o[d.kind] ??= []).push(d.name); return o; };
export const options = (k: ByKind, s: Slot) => s.kinds.flatMap((x) => k[x] ?? []);
/** Keeps only real dishes for the given meals, and no more of each than the format allows. */
export function cleanDishes(v: unknown, k: ByKind, meals: readonly string[] = MEAL_KEYS): Dishes {
  const o: Dishes = {}; if (!v || typeof v !== "object") return o;
  for (const m of MEAL_KEYS) { const list = (v as any)[m]; if (!meals.includes(m) || !Array.isArray(list)) continue; const keep = SLOTS[m].flatMap((s) => options(k, s).filter((n) => list.includes(n)).slice(0, s.n)); if (keep.length) o[m] = keep; }
  return o;
}
export const countDishes = (d: Dishes | null | undefined) => MEAL_KEYS.reduce((s, m) => s + (d?.[m]?.length ?? 0), 0);
export const dishLines = (d: Dishes | null | undefined): [string, string][] => MEAL_KEYS.filter((m) => d?.[m]?.length).map((m) => [MEAL_LABEL[m], d![m]!.join(", ")]);
