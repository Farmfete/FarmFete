import { NewBookingPage } from "@/components/bookings/new-booking";

// access: unitList (inventory.read); the forms post to manualHold (booking.manage) / blockDates (inventory.manage)
export default function NewBooking({ searchParams }: PageProps<"/admin/bookings/new">) {
  return <NewBookingPage base="/admin" searchParams={searchParams} />;
}
