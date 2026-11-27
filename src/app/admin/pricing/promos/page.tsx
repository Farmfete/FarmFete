import { promoList } from "@/server/pricing/admin";
import { formatDate } from "@/lib/format/dates";
import { formatINR, paiseToRupeeString } from "@/lib/format/money";
import { ActionForm, Checkbox, Field, Select } from "@/components/forms/form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { promoAction } from "../actions";

type Promo = Awaited<ReturnType<typeof promoList.page>>[number];
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const CHANNELS = [["DIRECT", "Direct"], ["OTA", "OTA"], ["CORPORATE", "Corporate"]] as const;

function PromoFields({ p }: { p?: Promo }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field name="code" label="Code" defaultValue={p?.code ?? ""} autoCapitalize="characters" placeholder="WELCOME10" required />
        <Select name="type" label="Discount" defaultValue={p?.type ?? "PERCENT"} options={[{ value: "PERCENT", label: "Percentage off" }, { value: "FLAT", label: "Flat ₹ off" }]} />
        <Field name="value" label="Value" defaultValue={p ? (p.type === "PERCENT" ? String(p.value / 100) : paiseToRupeeString(p.value)) : ""} placeholder="10 or 2000" required />
        <Field name="maxDiscount" label="Cap (₹, optional)" defaultValue={p?.maxDiscountPaise ? paiseToRupeeString(p.maxDiscountPaise) : ""} />
      </div>
      <Field name="description" label="Description" defaultValue={p?.description ?? ""} />
      <div className="grid gap-3 sm:grid-cols-4">
        <Field name="validFrom" label="Can be used from" type="date" defaultValue={iso(p?.validFrom ?? null)} />
        <Field name="validTo" label="Can be used until" type="date" defaultValue={iso(p?.validTo ?? null)} />
        <Field name="stayFrom" label="For stays from" type="date" defaultValue={iso(p?.stayFrom ?? null)} />
        <Field name="stayTo" label="For stays until (last night)" type="date" defaultValue={iso(p?.stayTo ?? null)} />
      </div>
      <div className="grid items-end gap-3 sm:grid-cols-4">
        <Field name="maxUses" label="Usage limit" type="number" min={1} defaultValue={p?.maxUses ?? ""} hint={p ? `Used ${p.usesCount} times` : "Blank = unlimited"} />
        <Field name="minNights" label="Minimum nights" type="number" min={1} defaultValue={p?.minNights ?? ""} />
        <fieldset className="space-y-1 sm:col-span-2">
          <legend className="text-sm font-medium">Channels (none ticked = all)</legend>
          <div className="flex gap-4">{CHANNELS.map(([v, l]) => <Checkbox key={v} name="channels" value={v} label={l} defaultChecked={p?.channels.includes(v) ?? false} />)}</div>
        </fieldset>
      </div>
      <Checkbox name="isActive" label="Active" defaultChecked={p?.isActive ?? true} />
    </>
  );
}

// access: promoList (pricing.read); edits post to savePromo (pricing.manage)
export default async function Promos() {
  const promos = await promoList.page();
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">New promo code (layer 8)</CardTitle>
          <CardDescription>Applies to the room nights only (not meals, extras or add-ons), and never takes a night below its floor. A usage is counted when the booking is confirmed.</CardDescription>
        </CardHeader>
        <CardContent><ActionForm action={promoAction.bind(null, null)} submitLabel="Create code" resetOnSuccess><PromoFields /></ActionForm></CardContent>
      </Card>
      <ul className="space-y-3">
        {promos.map((p) => (
          <li key={p.id}>
            <details className="rounded-lg border bg-card">
              <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 p-4">
                <span className="flex items-center gap-2 font-mono font-medium">{p.code}{!p.isActive ? <Badge variant="secondary">Off</Badge> : null}</span>
                <span className="text-sm text-muted-foreground">
                  <span className="text-foreground">{p.type === "PERCENT" ? `${p.value / 100}% off` : `${formatINR(p.value)} off`}</span>
                  {p.minNights ? ` · ${p.minNights}+ nights` : ""}{p.channels.length ? ` · ${p.channels.join(", ").toLowerCase()}` : ""}
                  {p.validTo ? ` · until ${formatDate(iso(p.validTo))}` : ""} · used {p.usesCount}{p.maxUses ? `/${p.maxUses}` : ""}
                </span>
              </summary>
              <div className="border-t p-4"><ActionForm action={promoAction.bind(null, p.id)}><PromoFields p={p} /></ActionForm></div>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
