import Link from "next/link";
import { Paperclip, Plus } from "lucide-react";
import { expenseForm, expenseList } from "@/server/books/accounts";
import { formatDate, localDate } from "@/lib/format/dates";
import { approveExpenseAction, rejectExpenseAction } from "@/app/actions/accounts";
import { ActionForm, Field, Select } from "@/components/forms/form";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { buttonVariants } from "@/components/ui/button";
import { AccountsTabs, Money } from "@/components/accounts/tabs";
import { cn } from "@/lib/utils";

const FILTERS = [["open", "To approve"], ["unpaid", "Approved, not paid yet"], ["paid", "Paid"], ["all", "All"]] as const;
const STATUS: Record<string, string> = { SUBMITTED: "To approve", NEEDS_EVIDENCE: "Needs the bill", APPROVED: "Owed (staff or supplier)", PAID: "Paid", REJECTED: "Rejected", VOID: "Reversed" };
const FUNDING: Record<string, string> = { CASH_CUSTODY: "cash", BANK: "bank", STAFF_PERSONAL: "staff paid", ON_CREDIT: "on credit" };

// access: expenseList (expense.read); approving and entering need expense.approve
export default async function Expenses({ searchParams }: PageProps<"/manager/accounts/expenses">) {
  const sp = await searchParams;
  const status = (typeof sp.status === "string" ? sp.status : "open") as "open";
  const r = await expenseList.page({ status, month: typeof sp.month === "string" && sp.month ? sp.month : undefined });
  const form = r.canApprove ? await expenseForm.page() : null;
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="Expenses" subtitle="Bills and spends, with their photos">
        {r.canApprove ? <Link href="/manager/accounts/expenses/new" className={buttonVariants({ size: "sm" })}><Plus aria-hidden />Add expense</Link> : null}
      </PageHeader>
      <AccountsTabs current="/manager/accounts/expenses" />
      <nav aria-label="Show" className="flex flex-wrap gap-1">
        {FILTERS.map(([v, l]) => <Link key={v} href={`/manager/accounts/expenses?status=${v}`} aria-current={status === v ? "page" : undefined} className={cn("rounded-full border px-3 py-1 text-sm", status === v ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>{l}</Link>)}
      </nav>
      {r.rows.length === 0 ? <EmptyState>{status === "open" ? "Nothing waiting for approval." : "No expenses here."}</EmptyState> : (
        <ul className="divide-y rounded-lg border">
          {r.rows.map((x) => (
            <li key={x.id} className="space-y-2 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <p className="font-medium">{x.description}{x.vendor ? <span className="font-normal text-muted-foreground"> · {x.vendor.name}</span> : null}</p>
                  <p className="text-xs text-muted-foreground">{formatDate(localDate(x.incurredAt))} · {x.categoryAccount.name} · {FUNDING[x.fundingSource] ?? x.fundingSource}{x.fundingAccount ? ` (${x.fundingAccount.name})` : ""} · by {x.spentBy.displayName} · {STATUS[x.status] ?? x.status}</p>
                </div>
                <Money paise={x.totalPaise} className="font-semibold" />
              </div>
              <p className="text-xs">
                {x.receiptMediaIds.length ? x.receiptMediaIds.map((m) => <a key={m} href={`/manager/accounts/bill/${m}`} target="_blank" rel="noreferrer" className="mr-3 inline-flex items-center gap-1 underline"><Paperclip className="size-3.5" aria-hidden />Bill</a>) : <span className="text-amber-800">No bill: {x.missingReceiptReason ?? "not given"}</span>}
              </p>
              {r.canApprove && form && (x.status === "SUBMITTED" || x.status === "NEEDS_EVIDENCE") ? (
                <div className="flex flex-wrap items-start gap-6">
                  <ActionForm action={approveExpenseAction.bind(null, x.id)} submitLabel="Approve" className="flex flex-wrap items-end gap-2 space-y-0">
                    <Select name="categoryAccountId" label="Category" defaultValue="" options={[{ value: "", label: `Keep: ${x.categoryAccount.name}` }, ...form.categories.map((c) => ({ value: c.id, label: c.name }))]} />
                  </ActionForm>
                  <details className="text-sm"><summary className="cursor-pointer text-muted-foreground">Reject</summary>
                    <ActionForm action={rejectExpenseAction.bind(null, x.id)} submitLabel="Reject" danger><Field name="reason" label="Why" required /></ActionForm>
                  </details>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
