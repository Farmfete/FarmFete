import Link from "next/link";
import { cashClosing } from "@/server/books/accounts";
import { currentActor } from "@/lib/access/guard";
import { addDays, formatDate } from "@/lib/format/dates";
import { closeDayAction, reopenAction } from "@/app/actions/accounts";
import { ActionForm, Field } from "@/components/forms/form";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AccountsTabs, Money } from "@/components/accounts/tabs";

// access: cashClosing (books.statements); reopening is books.manage (Owner)
export default async function CashClosing({ searchParams }: PageProps<"/manager/accounts/cash">) {
  const sp = await searchParams;
  const c = await cashClosing.page(typeof sp.date === "string" ? sp.date : undefined);
  const actor = await currentActor();
  const owner = actor.kind === "staff" && actor.permissions.has("books.manage");
  const blocked = c.accounts.some((a) => a.pendingReceipts || a.pendingExpenses);
  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title="Daily cash closing" subtitle={`${formatDate(c.date)}${c.lockedThrough ? ` · books closed up to ${formatDate(c.lockedThrough)}` : ""}`} />
      <AccountsTabs current="/manager/accounts/cash" />
      <nav className="flex gap-3 text-sm">
        <Link className="underline" href={`/manager/accounts/cash?date=${addDays(c.date, -1)}`}>Previous day</Link>
        {c.date < c.today ? <Link className="underline" href={`/manager/accounts/cash?date=${addDays(c.date, 1)}`}>Next day</Link> : null}
      </nav>
      {c.closed ? (
        <Card>
          <CardHeader><CardTitle>This day is closed</CardTitle><CardDescription>Nothing can be posted on or before {formatDate(c.lockedThrough!)}. Corrections go in as reversals on an open day.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <ul className="divide-y text-sm">
              {c.accounts.map((a) => <li key={a.id} className="flex justify-between py-1.5"><span>{a.name}</span><span>counted <Money paise={a.count?.countedPaise ?? null} />, books <Money paise={a.count?.expectedPaise ?? a.expectedPaise} />{a.count?.variancePaise ? <> · {a.count.variancePaise > 0 ? "over" : "short"} <Money paise={Math.abs(a.count.variancePaise)} /></> : null}</span></li>)}
            </ul>
            {owner ? (
              <details className="text-sm"><summary className="cursor-pointer text-muted-foreground">Reopen days (Owner)</summary>
                <ActionForm action={reopenAction} submitLabel="Reopen" danger>
                  <Field name="from" label="Reopen from" type="date" defaultValue={c.date} required />
                  <Field name="reason" label="Reason (kept in the audit log)" required />
                </ActionForm>
              </details>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Count and close</CardTitle>
            <CardDescription>Enter what is actually in each cash box. A difference is posted as cash short (Misc.) or over (Other income), the Owner is told, and the day locks.</CardDescription>
          </CardHeader>
          <CardContent>
            {blocked ? <p className="mb-3 rounded-md bg-amber-50 p-3 text-sm text-amber-900">Verify the cash payments and approve the cash expenses waiting for this day first, so what the books expect is final. <Link className="underline" href="/manager/accounts/expenses">Expenses</Link> · <Link className="underline" href="/staff/approvals">Payments to verify</Link></p> : null}
            <ActionForm action={closeDayAction.bind(null, c.date, c.accounts.map((a) => a.id))} submitLabel={`Close ${formatDate(c.date)}`}>
              {c.accounts.map((a) => (
                <fieldset key={a.id} className="grid gap-3 rounded-md border p-3 sm:grid-cols-[1fr_10rem_1fr]">
                  <legend className="px-1 text-sm font-medium">{a.name}{a.custodian ? ` · ${a.custodian.displayName}` : ""}</legend>
                  <div className="text-sm">
                    <p>Books expect <Money paise={a.expectedPaise} className="font-semibold" /></p>
                    {a.count ? <p className="text-muted-foreground">{a.count.countedBy.displayName} counted <Money paise={a.count.countedPaise} /></p> : <p className="text-muted-foreground">No count from the caretaker yet</p>}
                    {a.pendingReceipts ? <p className="text-amber-800">{a.pendingReceipts} payment(s) to verify</p> : null}
                    {a.pendingExpenses ? <p className="text-amber-800">{a.pendingExpenses} expense(s) to approve</p> : null}
                  </div>
                  <Field name={`count-${a.id}`} label="Counted (₹)" inputMode="decimal" defaultValue={a.count ? String(a.count.countedPaise / 100) : ""} />
                  <Field name={`note-${a.id}`} label="Note" defaultValue={a.count?.note ?? ""} />
                </fieldset>
              ))}
            </ActionForm>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
