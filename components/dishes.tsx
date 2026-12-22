"use client";
import Link from "next/link"; import { useEffect, useState } from "react"; import { ALSO, cleanDishes, countDishes, dishLines, MEAL_KEYS, MEAL_LABEL, options, SLOTS, type ByKind, type Dishes, type MealKey } from "@/lib/menu"; import { wa } from "@/lib/content";
const KEY = "farmfete-dishes";
/** Dishes picked on the Food page wait on the guest's own phone until they book. */
export const loadDishes = (k: ByKind): Dishes => { try { return cleanDishes(JSON.parse(localStorage.getItem(KEY) ?? "{}"), k); } catch { return {}; } };
export const keepDishes = (d: Dishes) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* private window */ } };
export function DishSlots({ meal, menu, value, onChange }: { meal: MealKey; menu: ByKind; value: Dishes; onChange: (d: Dishes) => void }) {
  const mine = value[meal] ?? [];
  return <div className="slots">{SLOTS[meal].map((s) => { const list = options(menu, s), got = mine.filter((n) => list.includes(n)), full = got.length >= s.n; if (!list.length) return null;
    const flip = (n: string) => onChange({ ...value, [meal]: got.includes(n) ? mine.filter((x) => x !== n) : s.n === 1 ? [...mine.filter((x) => !got.includes(x)), n] : [...mine, n] });
    return <details key={meal + s.label} name={`slot-${meal}`}><summary><b>{s.label}</b><span className={got.length ? "got" : ""}>{got.length ? got.join(", ") : `Choose ${s.n}`}{got.length > 0 && got.length < s.n && `, and ${s.n - got.length} more`}</span></summary>
      <div className="opts">{list.map((n) => <label key={n}><input type={s.n === 1 ? "radio" : "checkbox"} name={s.n === 1 ? `${meal}-${s.label}` : undefined} checked={got.includes(n)} disabled={s.n > 1 && full && !got.includes(n)} onChange={() => flip(n)} />{n}</label>)}</div>{got.length > 0 && <button type="button" className="linkish" onClick={() => onChange({ ...value, [meal]: mine.filter((x) => !got.includes(x)) })}>Clear {s.label.toLowerCase()}</button>}</details>; })}{ALSO[meal] && <p className="hint">{ALSO[meal]}</p>}</div>;
}
export function MealTabs({ meals, menu, value, onChange, charge }: { meals: MealKey[]; menu: ByKind; value: Dishes; onChange: (d: Dishes) => void; charge?: Partial<Record<MealKey, string>> }) {
  const [at, setAt] = useState<MealKey>(meals[0]), m = meals.includes(at) ? at : meals[0];
  return <><div className="tabs" role="group" aria-label="Meal">{meals.map((x) => <button type="button" key={x} aria-pressed={x === m} onClick={() => setAt(x)}>{MEAL_LABEL[x]}{value[x]?.length ? ` (${value[x]!.length})` : ""}</button>)}</div>{charge?.[m] && <p className="hint" style={{ margin: "0 0 8px" }}>{charge[m]}</p>}<DishSlots key={m} meal={m} menu={menu} value={value} onChange={onChange} /></>;
}
export function MenuPlanner({ menu, phone, charge }: { menu: ByKind; phone: string; charge: Partial<Record<MealKey, string>> }) {
  const [d, set] = useState<Dishes>({}); useEffect(() => set(loadDishes(menu)), [menu]);
  const n = countDishes(d), change = (x: Dishes) => { set(x); keepDishes(x); };
  return <div className="card planner"><MealTabs meals={MEAL_KEYS} menu={menu} value={d} onChange={change} charge={charge} />
    {n > 0 ? <div className="chosen"><h3>Your dishes</h3>{dishLines(d).map(([m, t]) => <p key={m}><strong>{m}:</strong> {t}</p>)}<div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}><Link className="btn" href="/book">Take these to my booking</Link><a className="btn line" href={wa(phone, `Hello FarmFete, these are the dishes I’d like. ${dishLines(d).map(([m, t]) => `${m}: ${t}.`).join(" ")}`)}>Send on WhatsApp</a></div><p className="hint" style={{ margin: "12px 0 0" }}>Already booked? Open your booking link on this device and your dishes will be filled in. <button type="button" className="linkish" onClick={() => change({})}>Clear all</button></p></div> : <p className="hint" style={{ margin: "14px 0 0" }}>Your choices are remembered on this device, so they’ll be waiting when you book.</p>}</div>;
}
