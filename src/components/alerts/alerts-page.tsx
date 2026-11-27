import Link from "next/link";
import { myAlerts } from "@/server/notify/staff-alerts";
import { acknowledgeAction } from "@/app/actions/alerts";
import { ActionButton } from "@/components/forms/form";
import { EmptyState, PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/format/dates";
import { cn } from "@/lib/utils";
import { PushToggle } from "./push-toggle";

/**
 * My alerts. "What changed" alerts show old → new and need Acknowledge; if nobody
 * acknowledges within the escalation time (default 1 hour), the manager is told.
 */
export async function AlertsPage({ base, show }: { base: "/admin" | "/staff" | "/manager"; show: "open" | "all" }) {
  const alerts = await myAlerts.page(show);
  const bookings = `${base}/bookings`;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="Alerts" subtitle={show === "open" ? "Changes to acknowledge and news to read" : "Everything sent to you lately"}>
        <Link href={`${base}/alerts${show === "open" ? "?all=1" : ""}`} className="text-sm underline">{show === "open" ? "Show all" : "Show open"}</Link>
      </PageHeader>
      <PushToggle publicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null} />
      {alerts.length === 0 ? <EmptyState>All caught up.</EmptyState> : null}
      <ul className="space-y-3">
        {alerts.map((a) => {
          const open = a.ackRequired ? !a.acknowledgedAt : !a.readAt;
          return (
            <li key={a.id} className={cn("rounded-lg border bg-card p-4", a.ackRequired && open && "border-amber-400 bg-amber-50/60")}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="font-medium">{a.subject}</p>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  {a.escalatedAt && open ? <Badge variant="destructive">Manager told</Badge> : null}
                  {formatDateTime(a.createdAt)}
                </span>
              </div>
              {a.preview ? (
                <ul className="mt-2 space-y-1 text-sm">
                  {a.preview.split("\n").filter(Boolean).map((line, i) => {
                    const [label, rest] = line.includes(": ") ? [line.slice(0, line.indexOf(": ")), line.slice(line.indexOf(": ") + 2)] : [null, line];
                    const [from, to] = rest.includes(" → ") && a.templateKey === "staff.change" ? rest.split(" → ") : [null, rest];
                    return (
                      <li key={i}>
                        {label ? <span className="font-medium">{label}: </span> : null}
                        {from !== null ? <><span className="text-muted-foreground line-through decoration-1">{from}</span> → <span className="font-semibold">{to}</span></> : rest}
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              <div className="mt-3 flex flex-wrap items-center gap-3">
                {open ? <ActionButton action={acknowledgeAction.bind(null, base, a.id)} label={a.ackRequired ? "Acknowledge" : "Mark read"} pendingLabel="Saving…" /> : <span className="text-xs text-muted-foreground">{a.ackRequired ? `Acknowledged ${formatDateTime(a.acknowledgedAt!)}` : "Read"}</span>}
                {a.bookingCode ? <Link href={`${bookings}/${a.bookingCode}`} className="text-sm underline">Open booking {a.bookingCode}</Link> : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
