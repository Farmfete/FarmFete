"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { inr } from "./labels";
import { priceMyChange, sendChangeRequest } from "@/app/guest/(portal)/b/[code]/actions";

type Stay = { checkIn: string; checkOut: string; adults: number; childAges: number[]; pets: number; addOns: { addOnId: string; quantity: number }[] };
type AddOn = { id: string; name: string; pricePaise: number; priceType: string };
type Priced = { afterPaise: number; beforePaise: number; differencePaise: number; paidPaise: number; bookable: boolean; restrictions: string[] };

function Count({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center justify-between py-2">
      <span>{label}</span>
      <span className="flex items-center gap-2">
        <Button type="button" variant="outline" size="icon" aria-label={`Fewer ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}><Minus aria-hidden /></Button>
        <output className="w-6 text-center tabular-nums">{value}</output>
        <Button type="button" variant="outline" size="icon" aria-label={`More ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}><Plus aria-hidden /></Button>
      </span>
    </div>
  );
}

/** New dates, guests or add-ons → the engine's price → a request to the manager. */
export function ChangeForm({ code, stay, addOns }: { code: string; stay: Stay; addOns: AddOn[] }) {
  const router = useRouter();
  const [w, setW] = useState<Stay>(stay);
  const [note, setNote] = useState("");
  const [priced, setPriced] = useState<{ key: string; p: Priced } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(w);
  const current = priced?.key === key ? priced.p : null;
  const qty = (id: string) => w.addOns.find((a) => a.addOnId === id)?.quantity ?? 0;
  const setQty = (id: string, n: number) => setW((s) => ({ ...s, addOns: [...s.addOns.filter((a) => a.addOnId !== id), ...(n > 0 ? [{ addOnId: id, quantity: n }] : [])] }));

  async function price() {
    setBusy(true); setError(null);
    const r = await priceMyChange(code, w);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setPriced({ key, p: r.data });
  }
  async function send() {
    setBusy(true); setError(null);
    const r = await sendChangeRequest(code, w, note);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    router.push(`/guest/b/${code}`);
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm">Check-in<Input type="date" value={w.checkIn} onChange={(e) => setW({ ...w, checkIn: e.target.value })} /></label>
        <label className="text-sm">Check-out<Input type="date" min={w.checkIn} value={w.checkOut} onChange={(e) => setW({ ...w, checkOut: e.target.value })} /></label>
      </div>
      <div className="divide-y rounded-lg border px-3">
        <Count label="Adults" value={w.adults} min={1} max={30} onChange={(n) => setW({ ...w, adults: n })} />
        <Count label="Children" value={w.childAges.length} min={0} max={12} onChange={(n) => setW({ ...w, childAges: n > w.childAges.length ? [...w.childAges, 6] : w.childAges.slice(0, n) })} />
        {w.childAges.length ? (
          <div className="flex flex-wrap gap-2 py-2">
            {w.childAges.map((a, i) => (
              <select key={i} aria-label={`Child ${i + 1} age`} className="h-9 rounded-md border px-2 text-sm" value={a} onChange={(e) => setW({ ...w, childAges: w.childAges.map((x, j) => (j === i ? Number(e.target.value) : x)) })}>
                {Array.from({ length: 18 }, (_, n) => <option key={n} value={n}>{n} yrs</option>)}
              </select>
            ))}
          </div>
        ) : null}
        <Count label="Pets" value={w.pets} min={0} max={4} onChange={(n) => setW({ ...w, pets: n })} />
      </div>
      {addOns.length ? (
        <div className="divide-y rounded-lg border px-3">
          {addOns.map((a) => <Count key={a.id} label={`${a.name} (${inr(a.pricePaise)})`} value={qty(a.id)} min={0} max={20} onChange={(n) => setQty(a.id, n)} />)}
        </div>
      ) : null}
      <label className="block text-sm">Anything we should know? (optional)<textarea rows={2} className="w-full rounded-md border px-3 py-2 text-sm" value={note} onChange={(e) => setNote(e.target.value)} /></label>

      {current ? (
        <div className="rounded-lg bg-muted p-4 text-sm" aria-live="polite">
          <p>New total {inr(current.afterPaise)} (was {inr(current.beforePaise)}).</p>
          <p className="mt-1 font-medium">{current.differencePaise > 0 ? `You'd pay ${inr(current.differencePaise)} more, once approved.` : current.differencePaise < 0 ? `${inr(-current.differencePaise)} less; anything you've paid over the new total is refunded to your original payment.` : "No change in price."}</p>
          {!current.bookable ? <p className="mt-1 text-amber-800">{current.restrictions.join(". ")}</p> : null}
        </div>
      ) : null}
      {error ? <p role="alert" className="rounded-md bg-amber-100 p-3 text-sm">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={busy || key === JSON.stringify(stay)} onClick={price}>See the new price</Button>
        <Button type="button" disabled={busy || !current || !current.bookable} onClick={send}>Send request to our manager</Button>
      </div>
      <p className="text-xs text-muted-foreground">Prices and availability are checked again when the manager approves.</p>
    </div>
  );
}
