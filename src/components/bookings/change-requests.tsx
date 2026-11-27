import Link from "next/link";
import { changeRequests, previewChange } from "@/server/bookings/changes";
import { decideChangeAction } from "@/app/actions/payments";
import { ActionForm, Field } from "@/components/forms/form";
import { EmptyState } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { formatINR } from "@/lib/format/money";

const KIND = { DATES: "New dates", GUESTS: "Guests", ADDONS: "Add-ons", CANCEL: "Cancel" } as const;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const party = (s: { adults: number; childAges: number[]; pets?: number }) => `${s.adults}A${s.childAges.length ? ` ${s.childAges.length}C` : ""}${s.pets ? ` ${s.pets} pet${s.pets === 1 ? "" : "s"}` : ""}`;

/** Guest change and cancellation requests, each re-priced now by the engine, with approve / decline. */
export async function ChangeRequests({ base }: { base: "/admin" | "/staff" | "/manager" }) {
  const list = await changeRequests.page("PENDING");
  if (!list.length) return <EmptyState>No guest requests waiting.</EmptyState>;
  const items = [];
  for (const r of list) items.push({ r, p: await previewChange.page(r.id).catch((e: Error) => ({ error: e.message })) });
  return (
    <ul className="space-y-3">
      {items.map(({ r, p }) => (
        <li key={r.id} className="rounded-lg border bg-card p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link href={`${base}/bookings/${r.booking.code}`} className="font-medium underline">{r.booking.code} · {r.booking.contact.firstName} {r.booking.contact.lastName}</Link>
            <Badge variant={r.kind === "CANCEL" ? "destructive" : "secondary"}>{KIND[r.kind]}</Badge>
          </div>
          <p className="mt-1 text-muted-foreground">Asked {formatDateTime(r.createdAt)}{r.note ? ` · “${r.note}”` : ""}</p>
          {"error" in p ? <p className="mt-2 text-destructive">{p.error}</p> : p.kind === "CANCEL" ? (
            <p className="mt-2">Policy{p.cancel.policy ? ` v${p.cancel.policy.version} (${p.cancel.policy.status.toLowerCase()})` : ""}: {p.cancel.daysBefore} days out, {p.cancel.refundPercent}% → refund <strong>{formatINR(p.cancel.refundPaise)}</strong> of {formatINR(p.cancel.paidPaise)} paid.</p>
          ) : (
            <div className="mt-2 space-y-1">
              <p>{formatDate(p.current.checkIn)} → {formatDate(p.current.checkOut)}, {party(p.current)} <span className="text-muted-foreground">becomes</span> {formatDate(p.wanted.checkIn)} → {formatDate(p.wanted.checkOut)}, {party(p.wanted)}{p.wanted.addOns.length !== p.current.addOns.length ? `, ${p.wanted.addOns.length} add-on${p.wanted.addOns.length === 1 ? "" : "s"}` : ""}</p>
              <p>Price {formatINR(p.beforePaise)} → <strong>{formatINR(p.afterPaise)}</strong> ({p.differencePaise >= 0 ? `guest pays ${formatINR(p.differencePaise)} more` : `${formatINR(-p.differencePaise)} less`}; paid so far {formatINR(p.paidPaise)})</p>
              {!p.bookable ? <p className="text-destructive">{p.restrictions.join(". ")}</p> : null}
            </div>
          )}
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <ActionForm action={decideChangeAction.bind(null, r.id, true)} submitLabel={r.kind === "CANCEL" ? "Approve & refund" : "Approve"} pendingLabel="Applying…">
              {r.kind === "CANCEL" && !("error" in p) && p.kind === "CANCEL" ? <Field name="refund" label="Refund (₹)" inputMode="decimal" defaultValue={String(p.cancel.refundPaise / 100)} /> : null}
              <Field name="note" label="Note to guest (optional)" />
            </ActionForm>
            <ActionForm action={decideChangeAction.bind(null, r.id, false)} submitLabel="Decline" pendingLabel="Declining…" danger>
              <Field name="note" label="Reason for the guest" required />
            </ActionForm>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Stay {formatDate(iso(r.booking.checkInDate))} → {formatDate(iso(r.booking.checkOutDate))}</p>
        </li>
      ))}
    </ul>
  );
}
