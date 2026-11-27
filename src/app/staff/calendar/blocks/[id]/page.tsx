import { BlockDetailPage } from "@/components/bookings/booking-detail";

// access: blockDetail (inventory.read)
export default async function Block({ params }: PageProps<"/staff/calendar/blocks/[id]">) {
  const { id } = await params;
  return <BlockDetailPage base="/staff" id={id} />;
}
