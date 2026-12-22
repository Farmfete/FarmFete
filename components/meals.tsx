"use client";
import { useState } from "react";
import { MEALS, MEAL_NAME, mealPrice, mealsTotal, type MealChoice, type MealPrices } from "@/lib/meals"; import { niceDate } from "@/lib/dates"; import { rs } from "@/lib/money";
type P = { days: string[]; prices: MealPrices; most: number; value: MealChoice; onChange: (v: MealChoice) => void; locked?: string[] };
export function MealPicker({ days, prices, most, value: v, onChange, locked = [] }: P) {
  const total = mealsTotal(prices, v), open = days.flatMap((d) => MEALS.map((m) => `${d}:${m}`)).filter((k) => !locked.includes(k)), all = open.length > 0 && open.every((k) => v.picks.includes(k));
  const flip = (k: string) => onChange({ ...v, picks: v.picks.includes(k) ? v.picks.filter((x) => x !== k) : [...v.picks, k] });
  return <div className="meals"><div className="scroll"><table><thead><tr><th><span className="sr">Day</span></th>{MEALS.map((m) => { const p = mealPrice(prices, m); return <th key={m}>{MEAL_NAME[m]}<small>{p ? `${rs(p)} each` : "on request"}</small></th>; })}</tr></thead>
    <tbody>{days.map((d) => <tr key={d}><th scope="row">{niceDate(d, { weekday: "short", day: "numeric", month: "short" })}</th>{MEALS.map((m) => { const k = `${d}:${m}`, l = locked.includes(k); return <td key={m}><label className="tick"><input type="checkbox" checked={l || v.picks.includes(k)} disabled={l} onChange={() => flip(k)} aria-label={`${MEAL_NAME[m]} on ${niceDate(d, { weekday: "long", day: "numeric", month: "long" })}${l ? ", already on your bill" : ""}`} /></label></td>; })}</tr>)}</tbody></table></div>
    <button type="button" className="linkish" onClick={() => onChange({ ...v, picks: all ? [] : open })}>{all ? "Clear all meals" : "Choose every meal"}</button>
    <div className="count"><span>People eating</span><div><button type="button" aria-label="Fewer people eating" disabled={v.people <= 1} onClick={() => onChange({ ...v, people: v.people - 1 })}>−</button><output>{v.people}</output><button type="button" aria-label="More people eating" disabled={v.people >= most} onClick={() => onChange({ ...v, people: v.people + 1 })}>+</button></div></div>
    <label className="f">Dishes you’d like, and any allergies (optional)<textarea rows={3} maxLength={1000} value={v.notes} onChange={(e) => onChange({ ...v, notes: e.target.value })} /></label>
    {v.picks.length > 0 && <div className="row"><span>Meals, paid at check-out</span><strong className="num">{total == null ? "We’ll confirm the charge" : rs(total)}</strong></div>}</div>;
}
/** On the guest's own booking page: add or change meals until a day before check-in. */
export function MealForm({ token, start, ...p }: { token: string; start: MealChoice } & Omit<P, "value" | "onChange">) {
  const [v, set] = useState(start), [msg, setMsg] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  async function send(e: React.FormEvent) { e.preventDefault(); setBusy(true); setErr(""); setMsg("");
    try { const r = await fetch("/api/meals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, meals: { ...v, shown: mealsTotal(p.prices, v) } }) }), j = await r.json(); if (r.ok) setMsg(v.picks.length ? "Saved. We’ve got your meals. You can change them here until 24 hours before check-in." : "Saved. No meals are requested."); else setErr(j.error); }
    catch { setErr("That didn’t save. Check your connection and try again."); } setBusy(false); }
  return <form onSubmit={send}><MealPicker {...p} value={v} onChange={(x) => { set(x); setMsg(""); }} />{err && <p className="err" role="alert">{err}</p>}{msg && <p className="note" role="status">{msg}</p>}<button className="btn" disabled={busy} style={{ marginTop: 14 }}>{busy ? "Saving…" : "Save meals"}</button></form>;
}
