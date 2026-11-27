import { notFound } from "next/navigation";
import { backofficeBooking } from "@/server/bookings/backoffice";
import { unitList } from "@/server/property/units";
import { pricingSetup } from "@/server/pricing/admin";
import { addOnList } from "@/server/property/addons";
import { formatDate } from "@/lib/format/dates";
import { PageHeader } from "@/components/shell/page-header";
import { ModifyBookingForm } from "@/components/backoffice/modify-form";

// access: backofficeBooking (booking.read); unitList / pricingSetup / addOnList (pricing.read); the form posts to modifyBooking (booking.manage)
export default async function ModifyBooking({ params }: PageProps<"/manager/bookings/[code]/modify">) {
  const { code } = await params;
  const b = await backofficeBooking.page(code);
  if (!b.can.modify) notFound();
  const units = (await unitList.page()).filter((u) => u.isActive).map((u) => ({ id: u.id, name: u.name, maxOccupancy: u.maxOccupancy }));
  const { mealPlans } = await pricingSetup.page();
  const addOns = (await addOnList.page()).filter((a) => a.isActive).map((a) => ({ id: a.id, name: a.name }));
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title={`Change ${b.code}`} subtitle={`Now: ${b.bookingUnits.map((u) => u.unit.name).join(", ")} · ${formatDate(b.checkIn)} → ${formatDate(b.checkOut)}. The new price comes from today's rates; staff are alerted to what changed.`} />
      <ModifyBookingForm
        code={b.code} units={units} mealPlans={mealPlans.map((m) => ({ code: m.code, name: m.name }))} addOns={addOns}
        current={{
          unitId: b.bookingUnits[0]?.unitId ?? "", mealPlan: b.bookingUnits[0]?.mealPlan?.code ?? "", checkIn: b.checkIn, checkOut: b.checkOut, adults: b.adults,
          childAges: b.childAges, pets: b.pets, addOns: b.addOns, discountPaise: b.discount ? -b.discount.amountPaise : 0, discountReason: b.discount?.reason ?? "",
        }}
      />
    </div>
  );
}
