import Link from "next/link";
import { openEnquiries } from "@/server/manager/boards";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/shell/page-header";
import { formatDate } from "@/lib/format/dates";
import { formatPhone } from "@/lib/format/phone";

export default async function Enquiries() {
  const rows = await openEnquiries.page();
  return (
    <div className="space-y-3">
      <PageHeader title="Enquiries" subtitle="Open, by next follow-up" />
      <Link href="/manager/queries" className="block rounded-lg border-2 border-primary/40 p-3 text-center font-medium">Open the Query Directory (quick add, quotes, pipeline)</Link>
      {rows.length === 0 ? <EmptyState>No open enquiries.</EmptyState> : null}
      <ul className="divide-y rounded-lg border bg-card">
        {rows.map((e) => (
          <li key={e.id} className="space-y-1 px-4 py-3">
            <div className="flex items-center justify-between"><Link href={`/manager/queries/${e.id}`} className="font-medium underline-offset-4 hover:underline">{e.name}</Link><Badge variant="secondary">{e.status.replace("_", " ").toLowerCase()}</Badge></div>
            <p className="text-sm text-muted-foreground">
              {e.productInterest} · {e.adults ?? "?"} guests · {e.enquiryDates.map((d) => formatDate(d.startDate.toISOString().slice(0, 10))).join(" / ")}
            </p>
            {e.phoneE164 ? <a href={`tel:${e.phoneE164}`} className="text-sm text-primary">{formatPhone(e.phoneE164)}</a> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
