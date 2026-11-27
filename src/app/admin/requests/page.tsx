import { PageHeader } from "@/components/shell/page-header";
import { ChangeRequests } from "@/components/bookings/change-requests";

// access: changeRequests / previewChange (booking.read / booking.manage) inside the component
export default function Requests() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Guest requests" subtitle="Changes and cancellations from the guest portal. Prices are recalculated now." />
      <ChangeRequests base="/admin" />
    </div>
  );
}
