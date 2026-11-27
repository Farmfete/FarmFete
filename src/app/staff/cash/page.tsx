import Link from "next/link";
import { myCashCount, NOTES } from "@/server/caretaker/desk";
import { cashBox, mySpends } from "@/server/caretaker/money";
import { staffWords } from "@/lib/i18n/server";
import { dayLabel } from "@/lib/i18n/staff";
import { formatDateTime } from "@/lib/format/dates";
import { formatINR } from "@/lib/format/money";
import { cashCountAction, handoverAction } from "@/app/actions/staff";
import { BigForm, CashCounter, RequestKey } from "@/components/staff/client";
import { Empty } from "@/components/staff/ui";

const rs = (p: number) => formatINR(p, { decimals: 0 });

// access: cashBox / myCashCount / mySpends (cash.own); forms post to submitCashCount, handOver (cash.own)
export default async function Cash() {
  const box = await cashBox.page();
  const c = await myCashCount.page();
  const spends = await mySpends.page();
  const { lang, w } = await staffWords();
  const statusWord = (s: string) => (s === "waiting" ? w("box.waiting") : s === "rejected" ? w("box.rejected") : s === "disputed" ? w("box.disputed") : "✓");
  const spendStatus = (s: string) => (s === "SUBMITTED" || s === "NEEDS_EVIDENCE" ? w("box.waiting") : s === "REJECTED" || s === "VOID" ? w("box.rejected") : w("spend.approved"));
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">{w("box.title")}</h1>

      {!box.account || !box.balance || !box.month ? <Empty>{w("box.none")}</Empty> : (
        <section className="space-y-3 rounded-2xl border-2 bg-card p-4">
          <p className="text-sm text-muted-foreground">{w("box.explain")}</p>
          <p className="flex items-baseline justify-between gap-2"><span className="text-base font-medium">{w("box.should")}</span><span className="text-3xl font-bold tabular-nums">{rs(box.balance.expected)}</span></p>
          <div className="grid grid-cols-3 gap-2 text-center">
            {([["box.in", box.month.collected], ["box.spent", box.month.spent], ["box.handed", box.month.handed]] as const).map(([k, v]) => (
              <div key={k} className="rounded-xl bg-muted/60 p-2"><p className="text-xs text-muted-foreground">{w(k)}</p><p className="text-lg font-semibold tabular-nums">{rs(v)}</p></div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{w("box.month")}</p>
        </section>
      )}

      <Link href="/staff/cash/spend" className="flex min-h-14 items-center justify-center rounded-xl bg-primary px-4 text-lg font-semibold text-primary-foreground">+ {w("spend.title")}</Link>

      <section id="count" className="space-y-3 rounded-2xl border-2 bg-card p-4">
        <h2 className="text-lg font-bold">{w("cash.count")}</h2>
        {c.todayDone ? <p className="rounded-xl bg-emerald-50 p-2 font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">✓ {w("cash.done")}</p> : null}
        {c.account ? (
          <BigForm action={cashCountAction} submit={w("cash.submit")}>
            <p className="text-sm text-muted-foreground">{w("cash.blind")}</p>
            <CashCounter notes={NOTES} notesLabel="" coinsLabel={w("cash.coins")} totalLabel={w("cash.total")} />
            <label className="block space-y-1"><span className="font-medium">{w("co.note")}</span><input name="note" className="h-14 w-full rounded-xl border-2 bg-card px-3 text-lg" /></label>
          </BigForm>
        ) : <Empty>{w("box.none")}</Empty>}
        {c.recent.length ? (
          <ul className="divide-y text-base">
            {c.recent.map((r) => (
              <li key={r.id} className="flex justify-between gap-2 py-2">
                <span>{dayLabel(lang, r.countDate.toISOString().slice(0, 10))}</span>
                <span className="tabular-nums">{rs(r.countedPaise)}</span>
                <span className={r.variancePaise === 0 ? "text-emerald-700" : "font-semibold text-destructive"}>
                  {r.variancePaise === 0 ? w("cash.matched") : `${r.variancePaise < 0 ? w("cash.short") : w("cash.over")} ${rs(Math.abs(r.variancePaise))}`}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {box.account && box.receivers.length ? (
        <section className="space-y-3 rounded-2xl border-2 bg-card p-4">
          <h2 className="text-lg font-bold">{w("hand.title")}</h2>
          <BigForm action={handoverAction} submit={w("hand.submit")} reset>
            <RequestKey />
            <label className="block space-y-1"><span className="font-medium">{w("hand.to")}</span>
              <select name="toAccountId" className="h-14 w-full rounded-xl border-2 bg-card px-3 text-lg" required>{box.receivers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
            </label>
            <label className="block space-y-1"><span className="font-medium">{w("hand.amount")}</span><input name="amount" inputMode="decimal" required className="h-14 w-full rounded-xl border-2 bg-card px-3 text-xl font-bold tabular-nums" /></label>
            <label className="block space-y-1"><span className="font-medium">{w("co.note")}</span><input name="note" className="h-14 w-full rounded-xl border-2 bg-card px-3 text-lg" /></label>
          </BigForm>
        </section>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-lg font-bold">{w("spend.mine.title")}</h2>
        {spends.length === 0 ? <Empty>{w("app.none")}</Empty> : (
          <ul className="divide-y rounded-2xl border-2 bg-card">
            {spends.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 px-4 py-3">
                <span className="text-sm">{s.description}<br /><span className="text-muted-foreground">{s.categoryAccount.name} · {dayLabel(lang, s.incurredAt.toISOString().slice(0, 10))} · {spendStatus(s.status)}</span></span>
                <span className="text-lg font-semibold tabular-nums">{rs(s.totalPaise)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {box.moves.length ? (
        <section className="space-y-2">
          <h2 className="text-lg font-bold">{w("box.history")}</h2>
          <ul className="divide-y rounded-2xl border-2 bg-card">
            {box.moves.map((m, i) => (
              <li key={i} className="flex items-center justify-between gap-2 px-4 py-3">
                <span className="text-sm">{m.kind === "in" ? w("box.in") : m.kind === "spent" ? w("box.spent") : w("box.handed")}: {m.what}<br /><span className="text-muted-foreground">{formatDateTime(m.at)} · {statusWord(m.status)}</span></span>
                <span className={`text-lg font-semibold tabular-nums ${m.kind === "in" ? "" : "text-muted-foreground"}`}>{m.kind === "in" ? "+" : "−"}{rs(m.amountPaise)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
