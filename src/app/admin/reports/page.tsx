import Link from "next/link";
import { INSIGHT_REPORTS, INSIGHT_TITLE } from "@/server/insights/reports";
import { guardPage } from "@/lib/access/guard";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const ABOUT: Record<string, string> = {
  funnel: "What became of the queries: by source, month and who handled them; why they were lost.",
  occupancy: "Nights sold, occupancy, ADR and RevPAR by home, weekday vs weekend and season.",
  revenue: "Recognised revenue by stream, direct vs OTA, and booking type.",
  pnl: "Profit and loss and cash flow, with the previous period and last year.",
  dues: "Dues ageing, refunds, and discounts and price overrides by who made the booking.",
  clients: "New vs repeat guests, top guests, how many came back.",
  reviews: "Rating trend, category scores and issue tags.",
  pricing: "What nights sold for against the rate card; promo codes.",
  staff: "Alerts acknowledged on time, tasks completed, cash differences.",
};

// access: books.read (the Owner); each report page calls its own op
export default async function Reports() {
  await guardPage({ perm: "books.read" }, async () => null);
  return (
    <div className="space-y-4">
      <PageHeader title="Reports" subtitle="Any date range, compared with the period before and last year; Excel and PDF from every report" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {INSIGHT_REPORTS.map((r, i) => (
          <Link key={r} href={`/admin/reports/${r}`} className="rounded-lg focus-visible:outline-2">
            <Card className="h-full transition-colors hover:bg-muted/40">
              <CardHeader><CardTitle className="text-base">{i + 1}. {INSIGHT_TITLE[r]}</CardTitle><CardDescription>{ABOUT[r]}</CardDescription></CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
