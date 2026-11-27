import Link from "next/link";
import { myBooking } from "@/server/guest/bookings";
import { PageHeader } from "@/components/shell/page-header";
import { PreArrivalForm } from "@/components/guest/pre-arrival-form";
import { formatDate } from "@/lib/format/dates";

export default async function Arrival({ params }: PageProps<"/guest/b/[code]/arrival">) {
  const { code } = await params;
  const b = await myBooking.page(code);
  const party = b.adults + b.childAges.length;
  if (!b.can.preArrival) {
    return (
      <>
        <PageHeader title="Arrival details" subtitle={b.code} />
        <p>The form {b.today < b.can.preArrivalOpensOn ? `opens on ${formatDate(b.can.preArrivalOpensOn)}` : "is closed for this booking"}. <Link className="underline" href={`/guest/b/${b.code}`}>Back to your booking</Link></p>
      </>
    );
  }
  const guests = b.bookingGuests.length
    ? b.bookingGuests.map((g) => ({ fullName: g.fullName, age: g.age === null ? "" : String(g.age), diet: g.diet ?? "VEG", allergyNotes: g.allergyNotes ?? "", isForeignNational: g.isForeignNational, nationality: g.nationality ?? "", idType: "" as const, idLast4: g.guestIdDocuments[0]?.idLast4 ?? "", hasId: g.guestIdDocuments.length > 0 }))
    : [{ fullName: "", age: "", diet: "VEG" as const, allergyNotes: "", isForeignNational: false, nationality: "", idType: "" as const, idLast4: "", hasId: false }];
  const today = b.today;
  const meals = b.mealServices.map((m) => ({ date: m.date.toISOString().slice(0, 10), mealType: m.mealType })).filter((m) => m.date >= today);
  return (
    <>
      <PageHeader title="Arrival details" subtitle={`${b.code} · ${formatDate(b.checkIn)} → ${formatDate(b.checkOut)}`} />
      <PreArrivalForm code={b.code} party={party} meals={meals} initial={{ guests, vehicleNumbers: b.vehicleNumbers, arrivalEta: b.arrivalEta ?? "13:00", specialRequests: b.specialRequests ?? "" }} />
    </>
  );
}
