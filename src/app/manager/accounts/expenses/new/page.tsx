import { expenseForm } from "@/server/books/accounts";
import { formatDate } from "@/lib/format/dates";
import { expenseAction } from "@/app/actions/accounts";
import { ActionForm, Field, Select } from "@/components/forms/form";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { AccountsTabs } from "@/components/accounts/tabs";

// access: expenseForm (expense.approve)
export default async function NewExpense() {
  const f = await expenseForm.page();
  const direct = f.categories.filter((c) => c.subtype === "DIRECT_COST");
  const other = f.categories.filter((c) => c.subtype !== "DIRECT_COST");
  return (
    <div className="max-w-2xl space-y-4">
      <PageHeader title="Add expense" subtitle={f.lockedThrough ? `Days up to ${formatDate(f.lockedThrough)} are closed` : undefined} />
      <AccountsTabs current="/manager/accounts/expenses" />
      <Card>
        <CardContent className="pt-6">
          <ActionForm action={expenseAction} submitLabel="Save expense" resetOnSuccess encType="multipart/form-data">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field name="amount" label="Amount (₹)" inputMode="decimal" required />
              <Field name="date" label="Date" type="date" defaultValue={f.today} max={f.today} required />
            </div>
            <Field name="description" label="What for" placeholder="Diesel for the generator, 40 litres" required />
            <div className="space-y-1.5">
              <label htmlFor="cat" className="text-sm font-medium">Category</label>
              <select id="cat" name="categoryAccountId" required defaultValue="" className="h-9 w-full rounded-md border bg-transparent px-3 text-sm">
                <option value="" disabled>Choose…</option>
                <optgroup label="Direct costs (per stay)">{direct.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
                <optgroup label="Running the property">{other.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Select name="paidFrom" label="Paid from" options={[...f.money.map((m) => ({ value: m.id, label: m.name })), { value: "staff", label: "A staff member's own money (we owe them)" }, { value: "credit", label: "On credit (we owe the supplier)" }]} />
              <Select name="paidByMembershipId" label="Who paid (if staff)" options={[{ value: "", label: "Me" }, ...f.people.map((p) => ({ value: p.id, label: p.displayName }))]} />
              <Field name="vendor" label="Supplier" placeholder="Shop or person" />
              <Field name="billRef" label="Bill number" />
              <Select name="unitId" label="For a home" hint="Leave as shared for the whole property" options={[{ value: "", label: "Shared" }, ...f.units.map((u) => ({ value: u.id, label: u.name }))]} />
            </div>
            <div className="space-y-1.5 text-sm">
              <label htmlFor="bill" className="font-medium">Photo of the bill</label>
              <input id="bill" name="bill" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" className="block w-full text-sm" />
            </div>
            <Field name="noBillReason" label="No bill? Say why" />
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
