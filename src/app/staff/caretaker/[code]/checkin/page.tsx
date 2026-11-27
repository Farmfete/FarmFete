import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { checkInSheet } from "@/server/caretaker/desk";
import { staffWords } from "@/lib/i18n/server";
import { ID_WORD, dayLabel, pick } from "@/lib/i18n/staff";
import { SOP_CONTEXT } from "@/lib/sop/actions";
import { formatINR, paiseToRupeeString } from "@/lib/format/money";
import { checkInAction, collectAction, confirmIdsAction, headcountAction, idPhotoAction } from "@/app/actions/staff";
import { BigForm, ChildAges, Choice, PhotoInput, Stepper } from "@/components/staff/client";
import { CollectBadge, ContactButtons, Step } from "@/components/staff/ui";
import { SopPanel } from "@/components/staff/sop-panel";

const input = "h-14 w-full rounded-xl border-2 bg-card px-3 text-lg";

// access: checkInSheet (booking.checkin); steps post to guarded ops
export default async function CheckIn({ params }: PageProps<"/staff/caretaker/[code]/checkin">) {
  const { code } = await params;
  const s = await checkInSheet.page(code);
  const { lang, w } = await staffWords();
  const d = s.details as { idsCheckedAt?: string; headcount?: { adults: number; chargePaise?: number; matched?: boolean } };
  const cash = s.accounts.find((a) => a.subtype === "CASH");
  const bank = s.accounts.find((a) => a.subtype === "BANK");
  const notReady = s.readiness.filter((r) => r.readiness !== "READY");
  const owed = s.collectPaise ?? 0;

  return (
    <div className="space-y-4">
      <Link href="/staff/caretaker" className="inline-flex min-h-11 items-center gap-1 text-base text-muted-foreground"><ArrowLeft className="size-5" aria-hidden />{w("app.back")}</Link>
      <header>
        <h1 className="text-2xl font-bold">{w("ci.title")}: {s.name}</h1>
        <p className="text-muted-foreground">{s.code} · {s.units.join(", ")} · {dayLabel(lang, s.checkIn)} → {dayLabel(lang, s.checkOut)}</p>
      </header>
      <ContactButtons phone={s.phone} callLabel={w("ct.call")} waLabel={w("ct.whatsapp")} />
      {notReady.length ? <p className="rounded-xl bg-destructive/10 p-3 font-semibold text-destructive">{w("ci.roomNotReady")}: {notReady.map((r) => `${r.name} (${r.readiness.toLowerCase().replace(/_/g, " ")})`).join(", ")}</p> : null}
      {!s.canCheckIn ? <p className="rounded-xl bg-muted p-3 font-medium">{w("ci.notToday")}</p> : null}

      <Step n={1} title={w("ci.step.ids")} done={!!d.idsCheckedAt}>
        {s.guests.length ? (
          <BigForm action={confirmIdsAction.bind(null, s.code)} submit={w("ci.seen")} tone="default">
            <ul className="divide-y">
              {s.guests.map((g) => (
                <li key={g.id} className="py-2">
                  <p className="text-base font-semibold">{g.name}{g.age !== null ? `, ${g.age}` : ""}{g.foreign ? " 🌐" : ""}</p>
                  {g.ids.length ? g.ids.map((x) => (
                    <label key={x.id} className="mt-1 flex min-h-12 items-center gap-3 rounded-xl bg-muted/60 px-3">
                      <input type="checkbox" name="doc" value={x.id} defaultChecked={x.verified} className="size-6 accent-primary" />
                      <span>{pick(lang, ID_WORD[x.type], x.type)}{x.last4 ? ` ··${x.last4}` : ""} · {w("ci.idOnFile")}</span>
                    </label>
                  )) : <p className="text-sm font-medium text-amber-700 dark:text-amber-400">{w("ci.noId")}</p>}
                </li>
              ))}
            </ul>
          </BigForm>
        ) : null}
        <details className="mt-3 rounded-xl border-2 p-3" open={s.guests.every((g) => !g.ids.length)}>
          <summary className="cursor-pointer text-base font-semibold">{w("ci.addId")}</summary>
          <BigForm action={idPhotoAction.bind(null, s.code)} submit={w("app.save")} reset className="mt-3">
            <label className="block space-y-1">
              <span className="font-medium">{w("ci.whose")}</span>
              <select name="guest" className={input} defaultValue={s.guests.find((g) => !g.ids.length)?.id ?? "new"}>
                {s.guests.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                <option value="new">{w("ci.newGuest")}</option>
              </select>
            </label>
            <label className="block space-y-1"><span className="font-medium">{w("ci.newGuestName")}</span><input name="newGuestName" className={input} autoComplete="off" /></label>
            <Choice name="idType" options={["AADHAAR", "DRIVING_LICENCE", "PASSPORT", "VOTER_ID", "OTHER"].map((v) => ({ value: v, label: pick(lang, ID_WORD[v]) }))} />
            <label className="block space-y-1"><span className="font-medium">{w("ci.last4")}</span><input name="idLast4" inputMode="text" maxLength={4} className={input} autoComplete="off" /></label>
            <PhotoInput name="photo" label={w("ci.takePhoto")} required pdf />
          </BigForm>
        </details>
      </Step>

      <Step n={2} title={w("ci.step.headcount")} done={!!d.headcount} id="headcount">
        <p className="mb-2 text-muted-foreground">{w("ci.booked")}: {s.adults} {w("ct.adults")}{s.children.length ? `, ${s.children.length} ${w("ct.children")}` : ""}{s.pets ? `, ${s.pets} ${w("ct.pets")}` : ""}</p>
        <BigForm action={headcountAction.bind(null, s.code)} submit={w("ci.saveCount")} tone="default">
          <p className="font-semibold">{w("ci.actual")}</p>
          <Stepper name="adults" label={w("ct.adults")} value={d.headcount?.adults ?? s.adults} min={1} max={s.maxOccupancy + 10} />
          <ChildAges label={w("ct.children")} ageLabel={w("ci.childAge")} initial={s.children} />
          <Stepper name="pets" label={w("ct.pets")} value={s.pets} max={10} />
        </BigForm>
        {d.headcount?.chargePaise ? <p className="mt-2 font-semibold text-amber-700 dark:text-amber-400">{w("ci.extraCharge")}: {formatINR(d.headcount.chargePaise, { decimals: 0 })} + GST</p> : null}
      </Step>

      {s.collectPaise !== null ? (
        <Step n={3} title={w("ci.step.collect")} done={owed === 0} id="collect">
          <CollectBadge paise={owed} label={w("ct.collect")} paidLabel={w("ct.nothingToCollect")} />
          {s.pending.length ? <p className="mt-1 text-sm text-muted-foreground">{s.pending.map((p) => `${formatINR(p.amountPaise, { decimals: 0 })} (${p.method === "CASH" ? w("ci.cash") : "UPI"})`).join(", ")} · {w("ct.waiting")}</p> : null}
          {(s.balancePaise ?? 0) > 0 ? (
            <div className="mt-3 rounded-xl border-2 p-3">
              <h3 className="mb-2 font-semibold">{w("ci.forBalance")}: {formatINR(s.balancePaise!, { decimals: 0 })}</h3>
              <PayForm code={s.code} purpose="STAY" amount={s.balancePaise!} cash={cash?.id} bank={bank?.id} w={w} />
            </div>
          ) : null}
          {(s.depositDuePaise ?? 0) > 0 ? (
            <div className="mt-3 rounded-xl border-2 p-3">
              <h3 className="mb-2 font-semibold">{w("ci.forDeposit")}: {formatINR(s.depositDuePaise!, { decimals: 0 })}</h3>
              <PayForm code={s.code} purpose="SECURITY_DEPOSIT" amount={s.depositDuePaise!} cash={cash?.id} bank={bank?.id} w={w} />
            </div>
          ) : null}
        </Step>
      ) : null}

      <Step n={4} title={w("ci.step.done")}>
        {owed > 0 ? <p className="mb-2 text-amber-700 dark:text-amber-400">{w("ci.stillOwed")}</p> : null}
        {s.canCheckIn ? <BigForm action={checkInAction.bind(null, s.code)} submit={`✓ ${w("ci.markIn")}`} /> : <p className="text-muted-foreground">{w("ci.notToday")}</p>}
      </Step>

      <SopPanel keys={SOP_CONTEXT.checkin} lang={lang} title={w("app.help")} booking={s.code} />
    </div>
  );
}

function PayForm({ code, purpose, amount, cash, bank, w }: { code: string; purpose: "STAY" | "SECURITY_DEPOSIT"; amount: number; cash?: string; bank?: string; w: (k: Parameters<Awaited<ReturnType<typeof staffWords>>["w"]>[0]) => string }) {
  return (
    <BigForm action={collectAction.bind(null, code)} submit={w("ci.record")} reset>
      <input type="hidden" name="purpose" value={purpose} />
      <input type="hidden" name="cashAccount" value={cash ?? ""} />
      <input type="hidden" name="bankAccount" value={bank ?? ""} />
      <Choice name="method" options={[...(cash ? [{ value: "CASH", label: `💵 ${w("ci.cash")}` }] : []), ...(bank ? [{ value: "UPI_TO_BANK", label: `📱 ${w("ci.upi")}` }] : [])]} />
      <label className="block space-y-1"><span className="font-medium">{w("ci.amount")}</span><input name="amount" inputMode="decimal" defaultValue={paiseToRupeeString(amount)} className={input} /></label>
      <label className="block space-y-1"><span className="font-medium">{w("ci.utr")}</span><input name="utr" inputMode="numeric" autoComplete="off" className={input} placeholder="UPI only" /></label>
    </BigForm>
  );
}
