import Link from "next/link";
import { spendOptions } from "@/server/caretaker/money";
import { staffWords } from "@/lib/i18n/server";
import { spendAction } from "@/app/actions/staff";
import { BigForm, PhotoInput, RequestKey } from "@/components/staff/client";

const input = "h-14 w-full rounded-xl border-2 bg-card px-3 text-lg";

// access: spendOptions (expense.submit); posts to submitSpend (expense.submit)
export default async function Spend() {
  const o = await spendOptions.page();
  const { w } = await staffWords();
  const paid = [
    ...(o.hasBox ? [{ value: "CASH_BOX", label: w("spend.box") }] : []),
    { value: "MY_MONEY", label: w("spend.mine") }, { value: "BUSINESS_UPI", label: w("spend.upi") }, { value: "SHOP_CREDIT", label: w("spend.credit") },
  ];
  return (
    <div className="space-y-4">
      <Link href="/staff/cash" className="text-base underline">‹ {w("box.title")}</Link>
      <h1 className="text-2xl font-bold">{w("spend.title")}</h1>
      <p className="text-muted-foreground">{w("spend.explain")}</p>
      <BigForm action={spendAction} submit={w("spend.submit")} reset>
        <RequestKey />
        <PhotoInput name="bill" label={w("spend.bill")} pdf />
        <label className="block space-y-1"><span className="font-medium">{w("spend.for")}</span>
          <select name="categoryAccountId" required className={input} defaultValue=""><option value="" disabled>—</option>{o.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </label>
        <label className="block space-y-1"><span className="font-medium">{w("spend.what")}</span><input name="description" required maxLength={200} className={input} /></label>
        <label className="block space-y-1"><span className="font-medium">{w("spend.amount")}</span><input name="amount" inputMode="decimal" required className={`${input} text-xl font-bold tabular-nums`} /></label>
        <fieldset className="space-y-1"><legend className="font-medium">{w("spend.paid")}</legend>
          <div className="grid gap-2">{paid.map((p, i) => (
            <label key={p.value} className="flex min-h-14 items-center gap-3 rounded-xl border-2 bg-card px-3 text-base font-semibold has-[:checked]:border-primary has-[:checked]:bg-primary/10">
              <input type="radio" name="paidFrom" value={p.value} defaultChecked={i === 0} className="size-5" />{p.label}
            </label>
          ))}</div>
        </fieldset>
        <label className="block space-y-1"><span className="font-medium">{w("spend.shop")}</span><input name="vendor" maxLength={80} className={input} /></label>
        <label className="block space-y-1"><span className="font-medium">{w("spend.home")}</span>
          <select name="unitId" className={input} defaultValue=""><option value="">{w("spend.allHomes")}</option>{o.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        </label>
        <label className="block space-y-1"><span className="font-medium">{w("spend.date")}</span><input type="date" name="date" defaultValue={o.today} max={o.today} className={input} /></label>
        <label className="block space-y-1"><span className="font-medium">{w("spend.noBill")}</span><input name="noBillReason" maxLength={200} className={input} /></label>
      </BigForm>
    </div>
  );
}
