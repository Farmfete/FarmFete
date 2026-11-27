import { myPurchases } from "@/server/kitchen/panel";
import { staffWords } from "@/lib/i18n/server";
import { dayLabel } from "@/lib/i18n/staff";
import { todayLocal } from "@/lib/format/dates";
import { purchaseAction } from "@/app/actions/staff";
import { BigForm, Choice, PhotoInput, RequestKey } from "@/components/staff/client";
import { Empty } from "@/components/staff/ui";

const input = "h-14 w-full rounded-xl border-2 bg-card px-3 text-lg";

// access: myPurchases (expense.submit); posts to submitPurchase (expense.submit)
export default async function Purchases() {
  const mine = await myPurchases.page();
  const { lang, w } = await staffWords();
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">{w("kt.buy")}</h1>
      <BigForm action={purchaseAction} submit={w("kt.submit")} reset>
        <RequestKey />
        <PhotoInput name="bill" label={w("kt.billPhoto")} pdf />
        <label className="block space-y-1"><span className="font-medium">{w("kt.vendor")}</span><input name="vendor" required className={input} autoComplete="on" /></label>
        <label className="block space-y-1"><span className="font-medium">{w("kt.bought")}</span><input name="description" required className={input} /></label>
        <label className="block space-y-1"><span className="font-medium">{w("kt.billAmount")}</span><input name="amount" required inputMode="decimal" className={input} /></label>
        <p className="font-medium">{w("kt.paidBy")}</p>
        <Choice name="paidBy" options={[{ value: "MY_MONEY", label: w("kt.myMoney") }, { value: "SHOP_CREDIT", label: w("kt.credit") }, { value: "BUSINESS_UPI", label: w("kt.businessUpi") }]} />
        <input type="hidden" name="billDate" value={todayLocal()} />
        <label className="block space-y-1"><span className="font-medium">{w("kt.noBill")}</span><input name="noBillReason" className={input} /></label>
      </BigForm>
      <section className="space-y-2">
        <h2 className="text-lg font-bold">{w("kt.mine")}</h2>
        {mine.length === 0 ? <Empty>{w("app.none")}</Empty> : (
          <ul className="divide-y rounded-2xl border-2 bg-card">
            {mine.map((e) => (
              <li key={e.id} className="px-4 py-3">
                <p className="font-semibold">{e.description}</p>
                <p className="text-sm text-muted-foreground">{e.vendor?.name ?? ""} · {dayLabel(lang, e.incurredAt.toISOString().slice(0, 10))} · {e.receiptMediaIds.length ? "📷" : "—"} · {e.status.replace(/_/g, " ").toLowerCase()}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
