import Link from "next/link";
import { CircleAlert, CircleCheck } from "lucide-react";
import { currentActor } from "@/lib/access/guard";
import { addDays, assertDate, formatDate, nightsBetween, todayLocal } from "@/lib/format/dates";
import { checkAvailability } from "@/server/availability/ops";
import { unitList, UNIT_KIND_LABEL } from "@/server/property/units";
import { pricingSetup } from "@/server/pricing/admin";
import { blockAction, holdAction } from "@/app/actions/availability";
import { ActionForm, Field, Select, TextArea } from "@/components/forms/form";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const valid = (v: unknown) => { if (typeof v !== "string") return null; try { assertDate(v); return v; } catch { return null; } };

export async function NewBookingPage({ base, searchParams }: { base: "/admin" | "/staff"; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const units = (await unitList.page()).filter((u) => u.isActive);
  const actor = await currentActor();
  const perms = actor.kind === "staff" ? actor.permissions : new Set<string>();
  const canHold = perms.has("booking.manage");
  const canBlock = perms.has("inventory.manage");
  const today = todayLocal();
  const unitId = typeof sp.unit === "string" && units.some((u) => u.id === sp.unit) ? sp.unit : (units[0]?.id ?? "");
  const checkIn = valid(sp.checkIn) ?? today;
  const checkOut = valid(sp.checkOut) && valid(sp.checkOut)! > checkIn ? valid(sp.checkOut)! : addDays(checkIn, 1);
  const mode = sp.mode === "block" || !canHold ? "block" : "hold";
  const unit = units.find((u) => u.id === unitId);
  const check = unit ? await checkAvailability.page({ unitIds: [unitId], checkIn, checkOut }) : null;
  const mealPlans = canHold ? (await pricingSetup.page()).mealPlans : [];
  const quoteHref = `${base === "/admin" ? "/admin/pricing/quote" : "/staff/quote"}?${new URLSearchParams({ unit: unitId, checkIn, checkOut })}`;

  const unitOptions = units.map((u) => ({ value: u.id, label: `${u.parent ? "  " : ""}${u.name} · ${UNIT_KIND_LABEL[u.kind]} · up to ${u.maxOccupancy}` }));
  const nights = nightsBetween(checkIn, checkOut);
  const tab = (m: string) => `${base}/bookings/new?${new URLSearchParams({ mode: m, unit: unitId, checkIn, checkOut })}`;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title={mode === "hold" ? "Hold dates for a guest" : "Block dates"} subtitle={unit ? `${unit.name} · ${formatDate(checkIn)} → ${formatDate(checkOut)} · ${nights} night${nights === 1 ? "" : "s"}` : undefined} />
      {canHold && canBlock ? (
        <div role="tablist" className="inline-flex rounded-md border p-0.5 text-sm">
          {(["hold", "block"] as const).map((m) => (
            <Link key={m} role="tab" aria-selected={mode === m} href={tab(m)} className={cn("rounded px-3 py-1", mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
              {m === "hold" ? "Hold for a guest" : "Block (maintenance / owner)"}
            </Link>
          ))}
        </div>
      ) : null}

      {check ? (
        <p className={cn("flex items-start gap-2 rounded-md border p-3 text-sm", check.available ? "border-emerald-600/40 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" : "border-destructive/40 bg-destructive/5 text-destructive")}>
          {check.available ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
          {check.available
            ? "These nights are free right now."
            : `Not free: ${[...new Set(check.conflicts.map((c) => `${c.unitName} ${c.state}${c.bookingCode ? ` (${c.bookingCode})` : c.source ? ` (${c.source})` : ""}`))].join(", ")}. Pick other dates or another unit.`}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{mode === "hold" ? "Guest and stay" : "Block"}</CardTitle>
          <CardDescription>
            {mode === "hold"
              ? "A manual hold keeps the dates for up to 24 hours while the guest pays. It frees up by itself if it isn't confirmed."
              : "Blocks don't expire. Use them for repairs, deep cleaning or the owner's own use."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {mode === "hold" ? (
            <ActionForm action={holdAction.bind(null, base)} submitLabel="Place hold" pendingLabel="Holding…">
              <Select name="unitId" label="Unit" options={unitOptions} defaultValue={unitId} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field name="checkIn" label="Check-in" type="date" min={today} defaultValue={checkIn} required />
                <Field name="checkOut" label="Check-out" type="date" min={addDays(today, 1)} defaultValue={checkOut} required />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field name="adults" label="Adults" type="number" min={1} max={100} defaultValue={2} required />
                <Field name="childAges" label="Children's ages" placeholder="e.g. 4, 9" hint="Leave blank if no children. Ages set child pricing." />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field name="guestName" label="Guest name" autoComplete="off" required />
                <Field name="guestPhone" label="Guest phone" type="tel" inputMode="tel" placeholder="+91 98200 00000" required />
              </div>
              <Field name="guestEmail" label="Guest email (optional)" type="email" />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field name="holdHours" label="Hold for (hours)" type="number" min={1} max={24} defaultValue={24} hint="Maximum 24 hours." />
                <Field name="reason" label="Note (optional)" placeholder="e.g. paying tonight by UPI" />
              </div>
              <fieldset className="space-y-4 rounded-md border p-3">
                <legend className="px-1 text-sm font-medium">Price</legend>
                <p className="text-xs text-muted-foreground">
                  The hold is priced by the rules and the price is locked with it. <Link href={quoteHref} className="underline" target="_blank">See the price first</Link>.
                </p>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Select name="channel" label="Channel" options={[{ value: "DIRECT", label: "Direct" }, { value: "OTA", label: "OTA" }, { value: "CORPORATE", label: "Corporate" }]} />
                  <Select name="mealPlan" label="Meals" options={[{ value: "", label: "Room only" }, ...mealPlans.filter((m) => m.meals.length).map((m) => ({ value: m.code, label: m.name }))]} />
                  <Field name="pets" label="Pets" type="number" min={0} max={10} defaultValue={0} />
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field name="promoCode" label="Promo code" autoCapitalize="characters" />
                  <Field name="adjustment" label="Manual change (₹)" placeholder="-1500" hint="Negative for a discount" />
                  <Field name="priceReason" label="Reason" hint="Needed for a manual change, or to override a minimum stay / no-check-in rule" />
                </div>
              </fieldset>
            </ActionForm>
          ) : (
            <ActionForm action={blockAction.bind(null, base)} submitLabel="Block dates" pendingLabel="Blocking…">
              <Select name="unitId" label="Unit" options={unitOptions} defaultValue={unitId} hint="Blocking the whole property blocks every cottage." />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field name="checkIn" label="From (first night)" type="date" defaultValue={checkIn} required />
                <Field name="checkOut" label="Until (morning after the last night)" type="date" defaultValue={checkOut} required />
              </div>
              <Select name="kind" label="Type" options={[{ value: "MAINTENANCE", label: "Maintenance" }, { value: "OWNER_BLOCK", label: "Owner use" }]} />
              <TextArea name="reason" label="Reason" placeholder="e.g. Geyser replacement in the master bathroom" required className="[&_textarea]:min-h-20" />
            </ActionForm>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
