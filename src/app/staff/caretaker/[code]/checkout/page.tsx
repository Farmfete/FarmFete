import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { checkOutSheet } from "@/server/caretaker/desk";
import { staffWords } from "@/lib/i18n/server";
import { dayLabel } from "@/lib/i18n/staff";
import { SOP_CONTEXT } from "@/lib/sop/actions";
import { formatINR, paiseToRupeeString } from "@/lib/format/money";
import { checkOutAction, collectAction, damageAction, depositAction, inspectionAction } from "@/app/actions/staff";
import { BigForm, Choice, PhotoInput } from "@/components/staff/client";
import { CollectBadge, ContactButtons, Step } from "@/components/staff/ui";
import { SopPanel } from "@/components/staff/sop-panel";
import { cn } from "@/lib/utils";

const input = "h-14 w-full rounded-xl border-2 bg-card px-3 text-lg";

// access: checkOutSheet (booking.checkin); steps post to guarded ops
export default async function CheckOut({ params }: PageProps<"/staff/caretaker/[code]/checkout">) {
  const { code } = await params;
  const s = await checkOutSheet.page(code);
  const { lang, w } = await staffWords();
  const d = s.details as { inspection?: Record<string, "ok" | "issue">; inspectionNote?: string; inspectedAt?: string; deposit?: { deductedPaise: number; returnedPaise: number; managerToSendPaise: number } };
  const m = s.money;
  const due = m ? Math.max(0, m.duePaise) : 0;

  return (
    <div className="space-y-4">
      <Link href="/staff/caretaker" className="inline-flex min-h-11 items-center gap-1 text-base text-muted-foreground"><ArrowLeft className="size-5" aria-hidden />{w("app.back")}</Link>
      <header>
        <h1 className="text-2xl font-bold">{w("co.title")}: {s.name}</h1>
        <p className="text-muted-foreground">{s.code} · {s.units.join(", ")} · → {dayLabel(lang, s.checkOut)}</p>
      </header>
      <ContactButtons phone={s.phone} callLabel={w("ct.call")} waLabel={w("ct.whatsapp")} />

      <Step n={1} title={w("co.step.inspect")} done={!!d.inspectedAt}>
        <BigForm action={inspectionAction.bind(null, s.code)} submit={w("co.saveInspection")} tone="default">
          <ul className="space-y-3">
            {s.inspection.map((i) => (
              <li key={i.key} className="space-y-1">
                <p className="font-medium">{lang === "hi" ? i.hi : i.en}</p>
                <Choice name={`item:${i.key}`} value={d.inspection?.[i.key] ?? ""} options={[{ value: "ok", label: `✓ ${w("co.ok")}` }, { value: "issue", label: `✗ ${w("co.issue")}` }]} />
              </li>
            ))}
          </ul>
          <label className="block space-y-1"><span className="font-medium">{w("co.note")}</span><textarea name="note" defaultValue={d.inspectionNote ?? ""} className="min-h-20 w-full rounded-xl border-2 bg-card p-3 text-lg" /></label>
        </BigForm>
      </Step>

      <Step n={2} title={w("co.step.damage")} done={s.damages.length > 0}>
        {s.damages.length ? (
          <ul className="mb-3 space-y-1">
            {s.damages.map((x) => (
              <li key={x.id} className={cn("flex justify-between gap-2 rounded-xl bg-muted/60 p-3", x.line?.voidedAt && "line-through opacity-60")}>
                <span>{x.description} · 📷 {x.mediaIds.length}</span>
                <span className="font-semibold tabular-nums">{x.line ? formatINR(x.line.amountPaise, { decimals: 0 }) : "—"}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <BigForm action={damageAction.bind(null, s.code)} submit={w("co.addDamage")} tone="default" reset>
          <label className="block space-y-1"><span className="font-medium">{w("co.whatDamaged")}</span><input name="description" className={input} /></label>
          <label className="block space-y-1"><span className="font-medium">{w("co.cost")}</span><input name="amount" inputMode="decimal" className={input} /></label>
          <PhotoInput name="photos" label={w("co.photos")} multiple required />
        </BigForm>
      </Step>

      {m ? (
        <Step n={3} title={w("co.step.money")} done={due === 0 && m.depositHeldPaise === 0 && m.depositPendingPaise === 0}>
          <CollectBadge paise={due} label={w("co.due")} paidLabel={w("ct.nothingToCollect")} />
          <p className="mt-2 text-base">{w("co.depositHeld")}: <strong>{formatINR(m.depositHeldPaise + m.depositPendingPaise, { decimals: 0 })}</strong>{m.depositPendingPaise ? ` (${formatINR(m.depositPendingPaise, { decimals: 0 })} ${w("ct.waiting")})` : ""}</p>
          {d.deposit ? <p className="mt-1 text-sm text-muted-foreground">✓ {formatINR(d.deposit.deductedPaise, { decimals: 0 })} / {formatINR(d.deposit.returnedPaise, { decimals: 0 })}{d.deposit.managerToSendPaise ? ` / ${formatINR(d.deposit.managerToSendPaise, { decimals: 0 })}` : ""}</p> : null}
          {m.depositHeldPaise + m.depositPendingPaise > 0 ? (
            <BigForm action={depositAction.bind(null, s.code)} submit={w("co.settle")} className="mt-3">
              <label className="flex min-h-14 items-center gap-3 rounded-xl border-2 bg-card px-3 text-base font-medium">
                <input type="checkbox" name="deduct" defaultChecked={due > 0} className="size-6 accent-primary" /> {w("co.deduct")}
              </label>
              <Choice name="rest" options={[...(s.myCash ? [{ value: "CASH", label: `💵 ${w("co.restCash")}` }] : []), { value: "MANAGER", label: w("co.restManager") }]} />
            </BigForm>
          ) : null}
          {due > 0 ? (
            <div className="mt-3 rounded-xl border-2 p-3">
              <h3 className="mb-2 font-semibold">{w("ci.record")}</h3>
              <BigForm action={collectAction.bind(null, s.code)} submit={w("ci.record")} reset>
                <input type="hidden" name="purpose" value={m.extrasDuePaise > 0 ? "EXTRAS" : "STAY"} />
                <input type="hidden" name="cashAccount" value={s.myCash?.id ?? ""} />
                <BankAccount />
                <Choice name="method" options={[{ value: "CASH", label: `💵 ${w("ci.cash")}` }, { value: "UPI_TO_BANK", label: `📱 ${w("ci.upi")}` }]} />
                <label className="block space-y-1"><span className="font-medium">{w("ci.amount")}</span><input name="amount" inputMode="decimal" defaultValue={paiseToRupeeString(due)} className={input} /></label>
                <label className="block space-y-1"><span className="font-medium">{w("ci.utr")}</span><input name="utr" inputMode="numeric" autoComplete="off" className={input} placeholder="UPI only" /></label>
              </BigForm>
            </div>
          ) : null}
        </Step>
      ) : null}

      <Step n={4} title={w("co.step.done")}>
        {!d.inspectedAt ? <p className="mb-2 text-amber-700 dark:text-amber-400">{w("co.inspectFirst")}</p> : null}
        {s.canCheckOut ? <BigForm action={checkOutAction.bind(null, s.code)} submit={`✓ ${w("co.markOut")}`} /> : null}
      </Step>

      <SopPanel keys={SOP_CONTEXT.checkout} lang={lang} title={w("app.help")} booking={s.code} />
    </div>
  );
}

/** The bank account UPI goes into (the first active one; the manager matches it when verifying). */
async function BankAccount() {
  const { receivingAccounts } = await import("@/server/bookings/backoffice-money");
  const accounts = await receivingAccounts.page();
  return <input type="hidden" name="bankAccount" value={accounts.find((a) => a.subtype === "BANK")?.id ?? ""} />;
}
