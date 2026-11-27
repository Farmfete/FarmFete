import { ZodError } from "zod";
import { previewQuote, pricingSetup } from "@/server/pricing/admin";
import { checkAvailability } from "@/server/availability/ops";
import { InvalidRequest } from "@/server/availability/engine";
import { addDays, assertDate, todayLocal } from "@/lib/format/dates";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QuoteBreakdown } from "./quote-breakdown";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const validDate = (v: string) => { try { assertDate(v); return v; } catch { return null; } };
const CHANNELS = [["DIRECT", "Direct website"], ["OTA", "OTA"], ["CORPORATE", "Corporate"]] as const;

/**
 * "What would a guest pay?" A plain GET form, so every preview is a shareable link.
 * Owner and Manager (pricing.read). Nothing is saved.
 */
export async function QuotePreviewPage({ searchParams, base }: { searchParams: Promise<SP>; base: "/admin" | "/staff" }) {
  const sp = await searchParams;
  const setup = await pricingSetup.page();
  const units = setup.units.filter((u) => u.isActive);
  const today = todayLocal();
  const unitId = units.some((u) => u.id === one(sp.unit)) ? one(sp.unit) : (units[0]?.id ?? "");
  const checkIn = validDate(one(sp.checkIn)) ?? addDays(today, 7);
  const checkOut = validDate(one(sp.checkOut)) && one(sp.checkOut) > checkIn ? one(sp.checkOut) : addDays(checkIn, 2);
  const adults = one(sp.adults) || "2";
  const childAgesRaw = one(sp.children);
  const pets = one(sp.pets) || "0";
  const channel = (["DIRECT", "OTA", "CORPORATE"].includes(one(sp.channel)) ? one(sp.channel) : "DIRECT") as "DIRECT";
  const mealPlan = one(sp.meal);
  const promoCode = one(sp.promo);
  const submitted = one(sp.unit) !== "";

  let result: Awaited<ReturnType<typeof previewQuote.page>> | null = null;
  let error: string | null = null;
  let available: boolean | null = null;
  if (submitted) {
    try {
      const childAges = childAgesRaw ? childAgesRaw.split(/[,\s]+/).filter(Boolean).map(Number) : [];
      result = await previewQuote.page({ unitId, checkIn, checkOut, adults, childAges, pets, channel, mealPlan, promoCode });
      available = (await checkAvailability.page({ unitIds: [unitId], checkIn, checkOut })).available;
    } catch (e) {
      if (e instanceof InvalidRequest) error = e.message;
      else if (e instanceof ZodError) error = e.issues[0]?.message ?? "Check the form";
      else throw e;
    }
  }
  const select = "h-9 w-full rounded-md border bg-transparent px-3 text-sm";
  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <div className="space-y-4">
        {base === "/staff" ? <PageHeader title="Quote" subtitle="What a guest would pay, with every rule shown" /> : null}
        <Card>
          <CardContent className="pt-6">
            <form method="get" className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="q-unit">Unit</Label>
                <select id="q-unit" name="unit" defaultValue={unitId} className={select}>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.name} (sleeps {u.maxOccupancy})</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5"><Label htmlFor="q-in">Check-in</Label><Input id="q-in" name="checkIn" type="date" defaultValue={checkIn} min={today} required /></div>
                <div className="space-y-1.5"><Label htmlFor="q-out">Check-out</Label><Input id="q-out" name="checkOut" type="date" defaultValue={checkOut} required /></div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5"><Label htmlFor="q-ad">Adults</Label><Input id="q-ad" name="adults" type="number" min={1} max={50} defaultValue={adults} /></div>
                <div className="col-span-2 space-y-1.5"><Label htmlFor="q-ch">Children&apos;s ages</Label><Input id="q-ch" name="children" placeholder="e.g. 4, 9" defaultValue={childAgesRaw} /></div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5"><Label htmlFor="q-pets">Pets</Label><Input id="q-pets" name="pets" type="number" min={0} max={10} defaultValue={pets} /></div>
                <div className="col-span-2 space-y-1.5">
                  <Label htmlFor="q-meal">Meals</Label>
                  <select id="q-meal" name="meal" defaultValue={mealPlan} className={select}>
                    <option value="">Room only</option>
                    {setup.mealPlans.filter((m) => m.meals.length).map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="q-chan">Channel</Label>
                  <select id="q-chan" name="channel" defaultValue={channel} className={select}>
                    {CHANNELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5"><Label htmlFor="q-promo">Promo code</Label><Input id="q-promo" name="promo" defaultValue={promoCode} autoCapitalize="characters" /></div>
              </div>
              <Button type="submit" className="w-full">Show price</Button>
            </form>
          </CardContent>
        </Card>
        <p className="text-xs text-muted-foreground">Priced as the guest would see it today: no manual discounts or overrides. Nothing is saved.</p>
      </div>
      <div className="min-w-0">
        {error ? <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p> : null}
        {result ? (
          <>
            {available === false ? <p className="mb-3 rounded-md border p-3 text-sm">These dates aren&apos;t free for this unit right now; the price is shown anyway.</p> : null}
            <QuoteBreakdown q={result.quote} title={`${result.quote.unitName} · ${result.quote.nights} night${result.quote.nights === 1 ? "" : "s"} · ${channel === "DIRECT" ? "Direct" : channel === "OTA" ? "OTA" : "Corporate"}`} />
            <p className="mt-2 text-xs text-muted-foreground">Rule set {result.ruleVersion}</p>
          </>
        ) : !error ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Pick a unit and dates to see the price.</p> : null}
      </div>
    </div>
  );
}
