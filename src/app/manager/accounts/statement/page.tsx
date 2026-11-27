import Link from "next/link";
import { accountStatement, balances } from "@/server/books/accounts";
import { formatDate } from "@/lib/format/dates";
import { reverseAction } from "@/app/actions/accounts";
import { ActionForm, Field } from "@/components/forms/form";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AccountsTabs, Money } from "@/components/accounts/tabs";

const SOURCE: Record<string, string> = { RECEIPT: "Payment", REFUND: "Refund", REVENUE_RECOGNITION: "Revenue", CHANNEL_CLAIM: "OTA claim", DEPOSIT_APPLIED: "Deposit used", EXPENSE: "Expense", TRANSFER: "Transfer", SETTLEMENT: "Razorpay payout", CASH_VARIANCE: "Cash closing", MANUAL: "Manual", OPENING_BALANCE: "Opening", DEPRECIATION: "Depreciation", REVERSAL: "Reversal" };

// access: accountStatement (books.statements: money accounts; books.read: all)
export default async function Statement({ searchParams }: PageProps<"/manager/accounts/statement">) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" && sp[k] ? (sp[k] as string) : undefined);
  let accountId = one("account");
  if (!accountId) accountId = (await balances.page()).rows.find((r) => r.subtype === "CASH" || r.subtype === "BANK")?.id;
  if (!accountId) return <EmptyState>No accounts yet.</EmptyState>;
  const s = await accountStatement.page({ accountId, from: one("from"), to: one("to") });
  const sel = "block h-9 rounded-md border bg-transparent px-2 text-sm";
  return (
    <div className="space-y-4">
      <PageHeader title={`${s.account.code} · ${s.account.name}`} subtitle={`${formatDate(s.from)} to ${formatDate(s.to)}`} />
      <AccountsTabs current="/manager/accounts/statement" />
      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        <label className="space-y-1"><span className="text-muted-foreground">Account</span>
          <select name="account" defaultValue={s.account.id} className={sel}>{s.accounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label>
        <label className="space-y-1"><span className="text-muted-foreground">From</span><input type="date" name="from" defaultValue={s.from} className={sel} /></label>
        <label className="space-y-1"><span className="text-muted-foreground">To</span><input type="date" name="to" defaultValue={s.to} className={sel} /></label>
        <button type="submit" className={buttonVariants({ size: "sm" })}>Show</button>
      </form>
      <Table>
        <TableHeader>
          <TableRow><TableHead>Date</TableHead><TableHead>Entry</TableHead><TableHead>What</TableHead><TableHead className="text-right">{s.debitLabel}</TableHead><TableHead className="text-right">{s.creditLabel}</TableHead><TableHead className="text-right">Balance</TableHead></TableRow>
        </TableHeader>
        <TableBody>
          <TableRow className="bg-muted/40"><TableCell colSpan={5} className="font-medium">Opening balance</TableCell><TableCell className="text-right font-medium"><Money paise={s.openingPaise} /></TableCell></TableRow>
          {s.rows.map((r) => (
            <TableRow key={r.id} className={r.reversed ? "text-muted-foreground line-through decoration-muted-foreground/50" : undefined}>
              <TableCell className="whitespace-nowrap">{formatDate(r.date)}</TableCell>
              <TableCell className="whitespace-nowrap text-xs"><span className="block">{r.number}</span><span className="text-muted-foreground">{SOURCE[r.source] ?? r.source}</span></TableCell>
              <TableCell className="max-w-md text-sm">
                {r.memo}{r.bookingCode ? <> · <Link className="underline" href={`/manager/bookings/${r.bookingCode}`}>{r.bookingCode}</Link></> : null}
                {r.reversible ? (
                  <details className="mt-1 text-xs"><summary className="cursor-pointer text-muted-foreground no-underline">Reverse</summary>
                    <ActionForm action={reverseAction.bind(null, r.entryId)} submitLabel="Post reversal" danger><Field name="reason" label="Why" required /></ActionForm>
                  </details>
                ) : null}
              </TableCell>
              <TableCell className="text-right">{r.debitPaise ? <Money paise={r.debitPaise} /> : null}</TableCell>
              <TableCell className="text-right">{r.creditPaise ? <Money paise={r.creditPaise} /> : null}</TableCell>
              <TableCell className="text-right"><Money paise={r.balancePaise} /></TableCell>
            </TableRow>
          ))}
          <TableRow className="bg-muted/40"><TableCell colSpan={5} className="font-medium">Closing balance</TableCell><TableCell className="text-right font-medium"><Money paise={s.closingPaise} /></TableCell></TableRow>
        </TableBody>
      </Table>
      {!s.rows.length ? <p className="text-sm text-muted-foreground">Nothing moved through this account in these dates.</p> : null}
    </div>
  );
}
