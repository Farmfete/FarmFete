import Link from "next/link";
import { redirect } from "next/navigation";
import { myBooking } from "@/server/guest/bookings";
import { myReviewLink } from "@/server/guest/self-service";
import { PageHeader } from "@/components/shell/page-header";

/** The review form lives at the guest's signed link (/review/<token>), the same one sent the day after check-out. */
export default async function Review({ params }: PageProps<"/guest/b/[code]/review">) {
  const { code } = await params;
  const b = await myBooking.page(code);
  if (b.can.review) redirect(`/review/${await myReviewLink.page(b.code)}`);
  return (
    <>
      <PageHeader title="Review your stay" subtitle={`${b.bookingUnits.map((u) => u.unit.name).join(", ")} · ${b.code}`} />
      <p>{b.review ? "Thanks — you've reviewed this stay." : "You can review after check-out."} <Link className="underline" href={`/guest/b/${b.code}`}>Back</Link></p>
    </>
  );
}
