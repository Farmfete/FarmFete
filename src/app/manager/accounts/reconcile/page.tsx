import Link from "next/link";
import { bankAccounts, reconciliation } from "@/server/books/recon";
import { formatDate } from "@/lib/format/dates";
import { bankImportAction, ignoreLineAction, razorpayImportAction } from "@/app/actions/accounts";
import { ActionForm, Field, Select } from "@/components/forms/form";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AccountsTabs, Money } from "@/components/accounts/tabs";
import { MatchButton, UnmatchButton } from "@/components/accounts/match-buttons";

// access: bankAccounts / reconciliation (books.manage)
export default async function Reconcile({ searchParams }: PageProps<"/manager/accounts/reconcile">) {
  const sp = await searchParams;
  const banks = await bankAccounts.page();
  const accountId = (typeof sp.account === "string" && sp.account) || banks[0]?.id;
  if (!accountId) return <EmptyState>Add a bank account in the chart of accounts first.</EmptyState>;
  const r = await reconciliation.page(accountId, typeof sp.month === "string" ? sp.month : undefined);
  const bankOpts = banks.map((b) => ({ value: b.id, label: b.name }));
  return (
    <div className="space-y-4">
      <PageHeader title="Bank & Razorpay" subtitle="Match the bank statement to the books; post Razorpay payouts with their fees" />
      <AccountsTabs current="/manager/accounts/reconcile" />
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Upload a bank statement</CardTitle><CardDescription>CSV from net banking (HDFC, SBI and most banks). Lines already uploaded are skipped; clear matches by amount, date and UTR are made at once.</CardDescription></CardHeader>
          <CardContent>
            <ActionForm action={bankImportAction} submitLabel="Upload" pendingLabel="Matching…" encType="multipart/form-data">
              <Select name="accountId" label="Account" defaultValue={accountId} options={bankOpts} />
              <input name="file" type="file" accept=".csv,text/csv" required className="block w-full text-sm" />
            </ActionForm>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Upload Razorpay settlements</CardTitle><CardDescription>Razorpay Dashboard → Reports → Settlement recon → CSV. Each payout is posted: net to the bank, fees as an expense, the payments it covers off the Razorpay balance.</CardDescription></CardHeader>
          <CardContent>
            <ActionForm action={razorpayImportAction} submitLabel="Upload" pendingLabel="Posting…" encType="multipart/form-data">
              <Select name="accountId" label="Paid into" options={bankOpts} />
              <input name="file" type="file" accept=".csv,text/csv" required className="block w-full text-sm" />
            </ActionForm>
          </CardContent>
        </Card>
      </div>
      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        <Select name="account" label="Account" defaultValue={accountId} options={bankOpts} />
        <label className="space-y-1"><span className="text-muted-foreground">Month</span><input type="month" name="month" defaultValue={r.month} className="block h-9 rounded-md border bg-transparent px-2" /></label>
        <button type="submit" className={buttonVariants({ size: "sm" })}>Show</button>
      </form>
      <div className="grid gap-3 sm:grid-cols-4">
        <Tile label="Books balance at month end" value={<Money paise={r.booksBalancePaise} />} />
        <Tile label="Bank's closing balance" value={r.bankBalance ? <Money paise={r.bankBalance.paise} /> : "—"} sub={r.bankBalance ? `on ${formatDate(r.bankBalance.on)}` : "upload a statement"} />
        <Tile label="Matched" value={r.counts.matched} sub={`${r.counts.open} open · ${r.counts.ignored} not for the books`} />
        <Tile label="In the books, not on the statement" value={r.inBooksOnly.length} />
      </div>
      {r.rows.length ? (
        <Table>
          <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Bank says</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>In the books</TableHead></TableRow></TableHeader>
          <TableBody>
            {r.rows.map((l) => (
              <TableRow key={l.id} className={l.ignored ? "text-muted-foreground" : undefined}>
                <TableCell className="whitespace-nowrap">{formatDate(l.date)}</TableCell>
                <TableCell className="max-w-sm text-sm">{l.description}{l.ref ? <span className="block text-xs text-muted-foreground">Ref {l.ref}</span> : null}</TableCell>
                <TableCell className="text-right"><Money paise={l.amountPaise} /></TableCell>
                <TableCell className="text-sm">
                  {l.matches.length ? (
                    <span className="flex flex-wrap items-center gap-2">{l.matches.map((m) => <span key={m.id}>✓ {m.journalLine.journalEntry.number} <span className="text-muted-foreground">{m.journalLine.journalEntry.memo}{m.confidence ? " (auto)" : ""}</span></span>)}<UnmatchButton lineId={l.id} /></span>
                  ) : l.ignored ? <span>Not for the books <UnmatchButton lineId={l.id} /></span> : (
                    <div className="space-y-1">
                      {l.suggestions.map((s) => <div key={s.id} className="flex flex-wrap items-center gap-2"><MatchButton lineId={l.id} journalLineId={s.id} label="Match" /><span>{s.number} · {formatDate(s.date)} · {s.memo}</span></div>)}
                      {!l.suggestions.length ? <span className="text-amber-800">Nothing in the books for this amount. <Link className="underline" href="/manager/accounts/expenses/new">Add an expense</Link> or <Link className="underline" href="/manager/accounts/transfers">a transfer</Link>, then come back.</span> : null}
                      <details className="text-xs"><summary className="cursor-pointer text-muted-foreground">Not for the books</summary><ActionForm action={ignoreLineAction.bind(null, l.id)} submitLabel="Mark"><Field name="reason" label="Why" required /></ActionForm></details>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : <EmptyState>No statement lines for this month. Upload the statement above.</EmptyState>}
      {r.inBooksOnly.length ? (
        <Card>
          <CardHeader><CardTitle className="text-base">In the books, not yet on a statement</CardTitle><CardDescription>Usually money still in transit; check anything older than a few days.</CardDescription></CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">{r.inBooksOnly.map((b) => <li key={b.id} className="flex justify-between gap-3 py-1.5"><span>{formatDate(b.date)} · {b.number} · {b.memo}</span><Money paise={b.amountPaise} /></li>)}</ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-lg font-semibold">{value}</p>{sub ? <p className="text-xs text-muted-foreground">{sub}</p> : null}</div>;
}
