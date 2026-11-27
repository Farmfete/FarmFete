import { BookingDetailPage } from "@/components/bookings/booking-detail";

// access: bookingDetail (booking.read)
export default async function Booking({ params }: PageProps<"/staff/bookings/[code]">) {
  const { code } = await params;
  return <BookingDetailPage base="/staff" code={code} />;
}
