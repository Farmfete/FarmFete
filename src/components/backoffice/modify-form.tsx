"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { modifyAction, previewModifyAction, type ModifyPreview } from "@/app/actions/backoffice";
import { formatINR } from "@/lib/format/money";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

type Current = { unitId: string; mealPlan: string; checkIn: string; checkOut: string; adults: number; childAges: number[]; pets: number; addOns: { addOnId: string; quantity: number }[]; discountPaise: number; discountReason: string };
const input = "h-9 w-full rounded-md border bg-transparent px-3 text-sm shadow-xs";
const toPaise = (s: string) => { const n = Number(s.replace(/[,₹\s]/g, "")); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0; };

function F({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="block space-y-1.5 text-sm"><span className="font-medium">{label}</span>{children}{hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}</label>;
}

export function ModifyBookingForm({ code, units, mealPlans, addOns, current }: {
  code: string; units: { id: string; name: string; maxOccupancy: number }[]; mealPlans: { code: string; name: string }[]; addOns: { id: string; name: string }[]; current: Current;
}) {
  const router = useRouter();
  const [unitId, setUnitId] = useState(current.unitId);
  const [mealPlan, setMealPlan] = useState(current.mealPlan);
  const [checkIn, setCheckIn] = useState(current.checkIn);
  const [checkOut, setCheckOut] = useState(current.checkOut);
  const [adults, setAdults] = useState(current.adults);
  const [kids, setKids] = useState(current.childAges.join(", "));
  const [pets, setPets] = useState(current.pets);
  const [extras, setExtras] = useState<Record<string, number>>(Object.fromEntries(current.addOns.map((a) => [a.addOnId, a.quantity])));
  const [discount, setDiscount] = useState(current.discountPaise ? String(current.discountPaise / 100) : "");
  const [discountReason, setDiscountReason] = useState(current.discountReason);
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<ModifyPreview | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const input_ = useMemo(() => ({
    wanted: {
      checkIn, checkOut, adults, pets, unitId, mealPlan: mealPlan || undefined,
      childAges: kids.split(/[,\s]+/).filter(Boolean).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 17),
      addOns: Object.entries(extras).filter(([, q]) => q > 0).map(([addOnId, quantity]) => ({ addOnId, quantity })),
    },
    discountPaise: toPaise(discount), discountReason: discountReason || undefined, reason,
  }), [checkIn, checkOut, adults, pets, unitId, mealPlan, kids, extras, discount, discountReason, reason]);

  const doPreview = () => start(async () => { setMsg(null); setPreview(await previewModifyAction(code, { ...input_, reason: input_.reason || "preview" })); });
  const save = () => start(async () => {
    const r = await modifyAction(code, input_);
    if (r?.ok) { router.push(`/manager/bookings/${code}`); router.refresh(); } else setMsg({ ok: false, text: r?.error ?? "Couldn't save" });
  });

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2"><F label="Home"><select className={input} value={unitId} onChange={(e) => { setUnitId(e.target.value); setPreview(null); }}>{units.map((u) => <option key={u.id} value={u.id}>{u.name} · up to {u.maxOccupancy}</option>)}</select></F></div>
          <F label="Meal plan"><select className={input} value={mealPlan} onChange={(e) => { setMealPlan(e.target.value); setPreview(null); }}><option value="">Default</option>{mealPlans.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}</select></F>
          <F label="Check-in"><input type="date" className={input} value={checkIn} onChange={(e) => { setCheckIn(e.target.value); setPreview(null); }} /></F>
          <F label="Check-out"><input type="date" className={input} value={checkOut} min={checkIn} onChange={(e) => { setCheckOut(e.target.value); setPreview(null); }} /></F>
          <F label="Adults"><input type="number" min={1} className={input} value={adults} onChange={(e) => { setAdults(Number(e.target.value)); setPreview(null); }} /></F>
          <F label="Children's ages" hint="e.g. 4, 9"><input className={input} value={kids} onChange={(e) => { setKids(e.target.value); setPreview(null); }} /></F>
          <F label="Pets"><input type="number" min={0} className={input} value={pets} onChange={(e) => { setPets(Number(e.target.value)); setPreview(null); }} /></F>
        </div>
        {addOns.length ? (
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Add-ons</legend>
            <ul className="grid gap-2 sm:grid-cols-2">
              {addOns.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
                  {a.name}
                  <input type="number" min={0} max={20} aria-label={`${a.name} quantity`} className="h-8 w-16 rounded-md border bg-transparent px-2" value={extras[a.id] ?? 0} onChange={(e) => { setExtras({ ...extras, [a.id]: Number(e.target.value) }); setPreview(null); }} />
                </li>
              ))}
            </ul>
          </fieldset>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <F label="Discount (₹)"><input inputMode="decimal" className={input} value={discount} onChange={(e) => { setDiscount(e.target.value); setPreview(null); }} /></F>
          <F label="Reason for discount"><input className={input} value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} /></F>
        </div>
        <F label="Why is this changing?" hint="Shown in the booking's timeline."><input className={input} value={reason} onChange={(e) => setReason(e.target.value)} /></F>

        {preview ? (
          preview.ok ? (
            <div className="rounded-md border p-3 text-sm" aria-live="polite">
              <div className="flex justify-between"><span className="text-muted-foreground">New stay price</span><span className="tabular-nums">{formatINR(preview.afterPaise)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Paid so far</span><span className="tabular-nums">{formatINR(preview.paidPaise)}</span></div>
              <div className="flex justify-between font-semibold">
                <span>{preview.differencePaise >= 0 ? "Difference to collect" : "Difference to refund"}</span>
                <span className="tabular-nums">{formatINR(Math.abs(preview.differencePaise))}</span>
              </div>
            </div>
          ) : <p role="alert" className="text-sm text-destructive">{preview.error}</p>
        ) : null}
        {msg ? <p role="alert" className={msg.ok ? "text-sm text-primary" : "text-sm text-destructive"}>{msg.text}</p> : null}
        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="outline" onClick={doPreview} disabled={pending}>{pending && !preview ? "Pricing…" : "Show new price"}</Button>
          <Button type="button" onClick={save} disabled={pending || !preview?.ok || reason.trim().length < 3}>{pending && preview ? "Saving…" : "Save change"}</Button>
          <Link href={`/manager/bookings/${code}`} className={buttonVariants({ variant: "ghost" })}>Back</Link>
        </div>
      </CardContent>
    </Card>
  );
}
