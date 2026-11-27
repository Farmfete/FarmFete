"use client";

import Link from "next/link";
import { ID_RETENTION_DAYS } from "@/lib/privacy";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DIET_LABEL, MEAL_LABEL } from "./labels";
import { savePreArrival } from "@/app/guest/(portal)/b/[code]/actions";

type Diet = "VEG" | "NON_VEG" | "JAIN" | "VEGAN" | "EGGETARIAN";
type IdType = "AADHAAR" | "PASSPORT" | "DRIVING_LICENCE" | "VOTER_ID" | "OTHER";
type Guest = { fullName: string; age: string; diet: Diet; allergyNotes: string; isForeignNational: boolean; nationality: string; idType: IdType | ""; idLast4: string; hasId: boolean };
type Meal = { date: string; mealType: "BREAKFAST" | "LUNCH" | "SNACKS" | "DINNER" | "BBQ" };

const DIETS: Diet[] = ["VEG", "NON_VEG", "JAIN", "VEGAN", "EGGETARIAN"];
const ID_TYPES: [IdType, string][] = [["AADHAAR", "Aadhaar"], ["PASSPORT", "Passport"], ["DRIVING_LICENCE", "Driving licence"], ["VOTER_ID", "Voter ID"], ["OTHER", "Other"]];
const sel = "h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm";
const human = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function PreArrivalForm(props: {
  code: string; party: number; meals: Meal[];
  initial: { guests: Guest[]; vehicleNumbers: string[]; arrivalEta: string; specialRequests: string };
}) {
  const router = useRouter();
  const [guests, setGuests] = useState<Guest[]>(props.initial.guests);
  const [vehicles, setVehicles] = useState(props.initial.vehicleNumbers.join(", "));
  const [eta, setEta] = useState(props.initial.arrivalEta);
  const [requests, setRequests] = useState(props.initial.specialRequests);
  const [files, setFiles] = useState<(File | null)[]>([]);
  const [perMeal, setPerMeal] = useState(false);
  const [mealDiets, setMealDiets] = useState<Record<string, Partial<Record<Diet, number>>>>({});
  const [state, setState] = useState<{ saving: boolean; error?: string }>({ saving: false });

  const defaultDiets = () => { const c: Partial<Record<Diet, number>> = {}; for (const g of guests) c[g.diet] = (c[g.diet] ?? 0) + 1; return c; };
  const upd = (i: number, p: Partial<Guest>) => setGuests((gs) => gs.map((g, j) => (j === i ? { ...g, ...p } : g)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState({ saving: true });
    const data = {
      guests: guests.map((g) => ({
        fullName: g.fullName, age: Number(g.age), diet: g.diet, allergyNotes: g.allergyNotes || undefined, isForeignNational: g.isForeignNational,
        nationality: g.isForeignNational ? g.nationality || undefined : undefined, idType: g.idType || undefined, idLast4: g.idLast4 || undefined,
      })),
      vehicleNumbers: vehicles.split(/[,\n]/).map((v) => v.trim()).filter(Boolean),
      arrivalEta: eta, specialRequests: requests || undefined,
      meals: perMeal ? props.meals.map((m) => ({ ...m, diets: mealDiets[`${m.date}|${m.mealType}`] ?? defaultDiets() })) : [],
    };
    const fd = new FormData();
    fd.set("data", JSON.stringify(data));
    files.forEach((f, i) => { if (f) fd.set(`id-${i}`, f); });
    const r = await savePreArrival(props.code, fd);
    if (!r.ok) { setState({ saving: false, error: r.error }); return; }
    router.push(`/guest/b/${props.code}`);
  }

  return (
    <form onSubmit={submit} className="space-y-8">
      <p className="rounded-md bg-muted/60 p-3 text-sm">
        Indian law asks guest houses to see an ID for every adult guest. Your ID photo is stored privately, seen only by our caretaker and manager, and deleted {ID_RETENTION_DAYS} days after your stay. Only the last 4 digits are kept with your booking. <Link href="/privacy" target="_blank" className="underline">Privacy Policy</Link>
      </p>
      <section>
        <h2 className="text-lg font-semibold">Who&apos;s coming</h2>
        <p className="text-sm text-muted-foreground">Up to {props.party} guests. The first is the person the booking is under.</p>
        <ol className="mt-3 space-y-4">
          {guests.map((g, i) => (
            <li key={i} className="rounded-lg border p-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_80px_140px]">
                <label className="text-sm">Full name<Input required value={g.fullName} onChange={(e) => upd(i, { fullName: e.target.value })} /></label>
                <label className="text-sm">Age<Input required inputMode="numeric" value={g.age} onChange={(e) => upd(i, { age: e.target.value.replace(/\D/g, "") })} /></label>
                <label className="text-sm">Food<select className={sel} value={g.diet} onChange={(e) => upd(i, { diet: e.target.value as Diet })}>{DIETS.map((d) => <option key={d} value={d}>{DIET_LABEL[d]}</option>)}</select></label>
              </div>
              <label className="mt-3 block text-sm">Allergies or food to avoid (optional)<Input value={g.allergyNotes} onChange={(e) => upd(i, { allergyNotes: e.target.value })} placeholder="e.g. peanuts, gluten" /></label>
              <div className="mt-3 grid gap-3 sm:grid-cols-[160px_100px_1fr]">
                <label className="text-sm">ID type<select className={sel} value={g.idType} onChange={(e) => upd(i, { idType: e.target.value as IdType })}><option value="">{g.hasId ? "On file" : "Choose"}</option>{ID_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
                <label className="text-sm">Last 4<Input maxLength={4} value={g.idLast4} onChange={(e) => upd(i, { idLast4: e.target.value })} /></label>
                <label className="text-sm">Photo or PDF of the ID<Input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFiles((fs) => { const n = [...fs]; n[i] = f; return n; }); }} /></label>
              </div>
              <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={g.isForeignNational} onChange={(e) => upd(i, { isForeignNational: e.target.checked })} /> Not an Indian citizen</label>
              {g.isForeignNational ? <label className="mt-2 block text-sm">Nationality<Input value={g.nationality} onChange={(e) => upd(i, { nationality: e.target.value })} /></label> : null}
              {i > 0 ? <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => { setGuests((gs) => gs.filter((_, j) => j !== i)); setFiles((fs) => fs.filter((_, j) => j !== i)); }}><Trash2 aria-hidden /> Remove</Button> : null}
            </li>
          ))}
        </ol>
        {guests.length < props.party ? <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setGuests((gs) => [...gs, { fullName: "", age: "", diet: "VEG", allergyNotes: "", isForeignNational: false, nationality: "", idType: "", idLast4: "", hasId: false }])}><Plus aria-hidden /> Add guest</Button> : null}
        <p className="mt-2 text-xs text-muted-foreground">IDs are stored privately, seen only by our staff at check-in, and deleted 120 days after your stay.</p>
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        <h2 className="text-lg font-semibold sm:col-span-2">Arrival</h2>
        <label className="text-sm">Expected arrival time<Input type="time" required value={eta} onChange={(e) => setEta(e.target.value)} /></label>
        <label className="text-sm">Vehicle numbers<Input value={vehicles} onChange={(e) => setVehicles(e.target.value)} placeholder="MH 12 AB 1234" /></label>
        <label className="text-sm sm:col-span-2">Special arrangements<textarea rows={3} className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm" value={requests} onChange={(e) => setRequests(e.target.value)} placeholder="Cake, decor, a cot for the baby, early check-in…" /></label>
      </section>

      {props.meals.length ? (
        <section>
          <h2 className="text-lg font-semibold">Meals</h2>
          <p className="text-sm text-muted-foreground">We cook to each guest&apos;s food choice above. Want something different on a particular day?</p>
          <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={perMeal} onChange={(e) => setPerMeal(e.target.checked)} /> Choose plates meal by meal</label>
          {perMeal ? (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-2 font-normal">Meal</th>{DIETS.slice(0, 3).map((d) => <th key={d} className="px-1 py-1 font-normal">{DIET_LABEL[d]}</th>)}</tr></thead>
                <tbody>
                  {props.meals.map((m) => {
                    const k = `${m.date}|${m.mealType}`;
                    const cur = mealDiets[k] ?? defaultDiets();
                    return (
                      <tr key={k} className="border-t">
                        <td className="py-1.5 pr-2">{human(m.date)} · {MEAL_LABEL[m.mealType]}</td>
                        {DIETS.slice(0, 3).map((d) => (
                          <td key={d} className="px-1"><Input aria-label={`${DIET_LABEL[d]} plates, ${human(m.date)} ${MEAL_LABEL[m.mealType]}`} className="h-8 w-14" inputMode="numeric" value={cur[d] ?? 0} onChange={(e) => setMealDiets((s) => ({ ...s, [k]: { ...cur, [d]: Number(e.target.value.replace(/\D/g, "") || 0) } }))} /></td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}

      {state.error ? <p role="alert" className="rounded-md bg-amber-100 p-3 text-sm">{state.error}</p> : null}
      <Button type="submit" size="lg" disabled={state.saving}>{state.saving ? "Saving…" : "Save arrival details"}</Button>
    </form>
  );
}
