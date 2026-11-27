import { currentActor } from "@/lib/access/guard";
import { todayLocal, addDays } from "@/lib/format/dates";
import { unitList } from "@/server/property/units";
import { pricingSetup } from "@/server/pricing/admin";
import { addOnList } from "@/server/property/addons";
import { receivingAccounts } from "@/server/bookings/backoffice-money";
import { PageHeader } from "@/components/shell/page-header";
import { OfflineBookingForm, type Prefill } from "@/components/backoffice/offline-booking-form";
import { conversionPrefill } from "@/server/crm/queries";
import { rebookPrefill } from "@/server/crm/clients";

type Search = Record<string, string | string[] | undefined>;

// access: unitList / pricingSetup / addOnList (pricing.read); receivingAccounts (payment.record); the form posts to createOfflineBooking (booking.manage)
export default async function NewOfflineBooking({ searchParams }: PageProps<"/manager/bookings/new">) {
  const sp: Search = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" && sp[k] ? (sp[k] as string) : undefined);
  const actor = await currentActor();
  const perms = actor.kind === "staff" ? actor.permissions : new Set<string>();
  const units = (await unitList.page()).filter((u) => u.isActive).map((u) => ({ id: u.id, name: u.name, maxOccupancy: u.maxOccupancy }));
  const { mealPlans } = await pricingSetup.page();
  const addOns = (await addOnList.page()).filter((a) => a.isActive).map((a) => ({ id: a.id, name: a.name, pricePaise: a.pricePaise, priceType: a.priceType }));
  const accounts = perms.has("payment.record") ? (await receivingAccounts.page()).map((a) => ({ id: a.id, name: a.name, subtype: a.subtype })) : [];
  const today = todayLocal();
  // Convert a query, or rebook a past stay: everything known is filled in.
  const fromQuery = one("enquiry") ? await conversionPrefill.page(one("enquiry")!) : null;
  const fromBooking = one("rebook") ? await rebookPrefill.page(one("rebook")!) : null;
  const prefill: Prefill = {
    ...(fromQuery ? {
      enquiryId: fromQuery.enquiryId, bookingType: fromQuery.bookingType, name: fromQuery.name, phone: fromQuery.phone, email: fromQuery.email, occasion: fromQuery.occasion,
      requests: fromQuery.requests, adults: fromQuery.adults, childAges: fromQuery.childAges, checkIn: fromQuery.checkIn ?? undefined, checkOut: fromQuery.checkOut ?? undefined,
    } : {}),
    ...(fromBooking ? {
      bookingType: fromBooking.bookingType, name: fromBooking.name, phone: fromBooking.phone, email: fromBooking.email, occasion: fromBooking.occasion, requests: fromBooking.requests,
      adults: fromBooking.adults, childAges: fromBooking.childAges, pets: fromBooking.pets, unitId: fromBooking.unitId ?? undefined, mealPlan: fromBooking.mealPlan ?? undefined, addOns: fromBooking.addOns,
    } : {}),
    ...(one("phone") ? { phone: one("phone") } : {}),
    ...(one("name") ? { name: one("name") } : {}),
  };
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={fromQuery ? `Convert query: ${fromQuery.name}` : fromBooking ? `Rebook ${fromBooking.from}: ${fromBooking.name}` : "New booking"} subtitle={fromBooking ? "Same home, party, meal plan and add-ons. Pick the new dates." : "Phone, walk-in, WhatsApp, OTA or corporate. Priced by the same engine as the website."} />
      <OfflineBookingForm
        units={units} mealPlans={mealPlans.map((m) => ({ code: m.code, name: m.name }))} addOns={addOns} accounts={accounts}
        defaults={{ checkIn: prefill.checkIn ?? (fromBooking ? addDays(today, 7) : addDays(today, 1)), checkOut: prefill.checkOut ?? (fromBooking ? addDays(today, 8) : addDays(today, 2)) }} prefill={prefill} canRecord={perms.has("payment.record")} isOwner={actor.kind === "staff" && actor.baseRole === "OWNER_ADMIN"}
      />
    </div>
  );
}
