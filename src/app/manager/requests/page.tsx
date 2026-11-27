import { PageHeader } from "@/components/shell/page-header";
import { ChangeRequests } from "@/components/bookings/change-requests";

// access: changeRequests / previewChange (booking.read / booking.manage) inside the component
export default function ManagerRequests() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Guest requests" subtitle="Date, guest and add-on changes and cancellations asked for in the guest portal. Prices are recalculated now." />
      <ChangeRequests base="/manager" />
    </div>
  );
}
