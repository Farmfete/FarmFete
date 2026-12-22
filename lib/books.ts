import { addMonths, today } from "./dates.ts";
import { one, rows } from "./db.ts";
import { splitGst, toPaise } from "./money.ts";
import { getConfig } from "./settings.ts";

/** Money columns for each booking, used by lists and reports alike. */
export const BOOKING_MONEY = `select b.*, coalesce(p.paid,0) paid_paise, coalesce(p.refunded,0) refunded_paise, coalesce(c.charges,0) charges_paise
  from bookings b
  left join lateral (select sum(amount_paise) filter (where kind='payment') paid, sum(amount_paise) filter (where kind='refund') refunded from payments where booking_id=b.id) p on true
  left join lateral (select sum(amount_paise) charges from charges where booking_id=b.id) c on true`;
export function due(b: any) {
  const net = b.paid_paise - b.refunded_paise;
  if (b.status === "cancelled") return { bill: b.cancel_charge_paise, net, balance: 0, refundDue: Math.max(0, net - b.cancel_charge_paise) };
  if (["hold", "expired"].includes(b.status)) return { bill: b.total_paise, net, balance: 0, refundDue: 0 };
  const bill = b.total_paise + b.charges_paise; return { bill, net, balance: Math.max(0, bill - net), refundDue: Math.max(0, net - bill) };
}

/** Cash, bank and Razorpay balances, built from every entry. Razorpay's fee comes off what it owes you. */
export async function balances() {
  const cfg = await getConfig();
  const out: Record<string, number> = { cash: toPaise(cfg.openingCash), bank: toPaise(cfg.openingBank), razorpay: 0 };
  for (const r of await rows(`select account, sum(v) v from (
      select account, case kind when 'payment' then amount_paise - fee_paise else -amount_paise end v from payments
      union all select account, -amount_paise from expenses union all select from_account, -amount_paise from transfers union all select to_account, amount_paise from transfers) x where account <> 'owner' group by 1`)) out[r.account] += r.v;
  const o = await rows(BOOKING_MONEY + ` where b.status in ('confirmed','review','checked_out','cancelled')`);
  let advances = 0, receivable = 0, refundsDue = 0;
  for (const b of o) { const d = due(b); if (["confirmed", "review"].includes(b.status)) advances += d.net; if (b.status === "checked_out") receivable += d.balance; if (b.status !== "confirmed" && b.status !== "review") refundsDue += d.refundDue; }
  return { cash: out.cash, bank: out.bank, razorpay: out.razorpay, advances, receivable, refundsDue };
}

/** Income counts when the guest checks out (or cancels, for the amount kept). Expenses count on the day spent. GST is never income. */
export async function profitAndLoss(from: string, to: string) {
  const stays = await rows(BOOKING_MONEY + ` where (b.status='checked_out' and b.checked_out_on >= $1 and b.checked_out_on < $2) or (b.status='cancelled' and b.cancelled_on >= $1 and b.cancelled_on < $2 and b.cancel_charge_paise > 0) order by coalesce(b.checked_out_on,b.cancelled_on)`, [from, to]);
  const income: Record<string, number> = { papa: 0, nest: 0, farm: 0, extras: 0, cancellations: 0 }; let gst = 0, taxable = 0;
  const lines = stays.map((b) => {
    const gross = b.status === "cancelled" ? b.cancel_charge_paise : b.total_paise + b.charges_paise;
    const all = splitGst(gross, b.gst_pct);
    if (b.status === "cancelled") income.cancellations += all.taxable;
    else { const x = splitGst(b.charges_paise, b.gst_pct).taxable; income.extras += x; income[b.home] += all.taxable - x; }
    gst += all.gst; taxable += all.taxable;
    return { code: b.code, invoice: b.invoice_no, name: b.name, date: b.checked_out_on ?? b.cancelled_on, home: b.home, status: b.status, gross, ...all, pct: b.gst_pct };
  });
  const expenses = await rows<{ category: string; v: number }>("select category, sum(amount_paise)::bigint v from expenses where spent_on >= $1 and spent_on < $2 group by 1 order by 2 desc", [from, to]);
  const fees = (await one("select coalesce(sum(fee_paise),0)::bigint v from payments where paid_on >= $1 and paid_on < $2", [from, to]))!.v;
  if (fees) expenses.push({ category: "Razorpay fees", v: fees });
  const totalIncome = Object.values(income).reduce((a, b) => a + b, 0), totalExpenses = expenses.reduce((a, e) => a + e.v, 0);
  return { income, totalIncome, expenses, totalExpenses, profit: totalIncome - totalExpenses, gst, taxable, lines };
}
export const monthRange = (month?: string) => { const from = (month ?? today().slice(0, 7)) + "-01"; return { from, to: addMonths(from, 1) }; };
