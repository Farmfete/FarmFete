import { transferForm } from "@/server/books/accounts";
import { formatDate } from "@/lib/format/dates";
import { transferAction } from "@/app/actions/accounts";
import { ActionForm, Field, Select } from "@/components/forms/form";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AccountsTabs, Money } from "@/components/accounts/tabs";

// access: transferForm (books.manage)
export default async function Transfers() {
  const f = await transferForm.page();
  const opts = f.accounts.map((a) => ({ value: a.id, label: `${a.code} · ${a.name}` }));
  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title="Transfers" subtitle="Money moving between your own accounts, people you owe, and the owner" />
      <AccountsTabs current="/manager/accounts/transfers" />
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Record a transfer</CardTitle>
            <CardDescription>
              Cash to the bank: from Cash at property to HDFC. Paying a staff member back: from Cash to Staff payables. An OTA payout: from OTA receivables to the bank. Paying GST: from the bank to GST payable. Owner putting money in: from Owner&apos;s capital to the bank.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={transferAction} submitLabel="Record transfer" resetOnSuccess>
              <Select name="fromAccountId" label="From" options={[{ value: "", label: "Choose…" }, ...opts]} />
              <Select name="toAccountId" label="To" options={[{ value: "", label: "Choose…" }, ...opts]} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field name="amount" label="Amount (₹)" inputMode="decimal" required />
                <Field name="date" label="Date" type="date" defaultValue={f.today} required />
              </div>
              <Field name="reference" label="Reference / UTR" hint="Helps match the bank statement" />
            </ActionForm>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Recent</CardTitle></CardHeader>
          <CardContent>
            {f.recent.length ? (
              <ul className="divide-y text-sm">
                {f.recent.map((t) => <li key={t.id} className="flex justify-between gap-3 py-1.5"><span>{formatDate(t.transferDate.toISOString().slice(0, 10))} · {t.fromAccount.name} → {t.toAccount.name}{t.reference ? <span className="text-muted-foreground"> · {t.reference}</span> : null}</span><Money paise={t.amountPaise} /></li>)}
              </ul>
            ) : <p className="text-sm text-muted-foreground">No transfers yet.</p>}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
