import Link from "next/link";
import { AlertTriangle, BedDouble, LogIn, LogOut, MessageSquareWarning, Plus } from "lucide-react";
import { arrivalsBoard, type GuestCard } from "@/server/caretaker/desk";
import { staffWords } from "@/lib/i18n/server";
import { dayLabel, type Lang, type WordKey } from "@/lib/i18n/staff";
import { SOP_CONTEXT } from "@/lib/sop/actions";
import { formatINR } from "@/lib/format/money";
import { BigLink, CollectBadge, ContactButtons, Empty, Fact } from "@/components/staff/ui";
import { SopPanel } from "@/components/staff/sop-panel";

type W = (k: WordKey) => string;

function party(w: W, g: GuestCard) {
  return [`${g.adults} ${w("ct.adults")}`, g.children.length ? `${g.children.length} ${w("ct.children")} (${g.children.join(", ")})` : null, g.pets ? `${g.pets} ${w("ct.pets")}` : null].filter(Boolean).join(" · ");
}

function Card({ g, w, lang, today }: { g: GuestCard; w: W; lang: Lang; today: string }) {
  const inHouse = g.status === "CHECKED_IN";
  return (
    <li className="space-y-3 rounded-2xl border-2 bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xl font-bold leading-tight">{g.name}</p>
          {g.stays ? <p className="text-sm font-semibold text-violet-700 dark:text-violet-300">↻ {lang === "hi" ? `पहले ${g.stays} बार आ चुके हैं` : `Stayed ${g.stays} time${g.stays === 1 ? "" : "s"} before`}</p> : null}
          <p className="text-sm text-muted-foreground">{g.type} · {g.code}</p>
        </div>
        <p className="shrink-0 text-right text-sm font-medium">{inHouse ? `→ ${dayLabel(lang, g.checkOut)}` : dayLabel(lang, g.checkIn)}</p>
      </div>
      <p className="flex items-center gap-2 text-base font-semibold"><BedDouble className="size-5 text-muted-foreground" aria-hidden />{g.units.join(", ")}{g.mealPlan ? <span className="font-normal text-muted-foreground">· {g.mealPlan}</span> : null}</p>
      <p className="text-base">{party(w, g)}</p>
      <dl className="space-y-1">
        {g.eta ? <Fact label={w("ct.eta")}>{g.eta}</Fact> : null}
        {g.vehicles.length ? <Fact label={w("ct.vehicles")}>{g.vehicles.join(", ")}</Fact> : null}
        {g.occasion ? <Fact label={w("ct.occasion")}>🎉 {g.occasion}</Fact> : null}
        {g.requests ? <Fact label={w("ct.requests")}>{g.requests}</Fact> : null}
        {g.setUp.length ? <Fact label={w("ct.setUp")}>{g.setUp.join(", ")}</Fact> : null}
        {!inHouse ? <Fact label={w("ct.form")}>{g.formIn ? `✓ ${w("ct.formIn")}` : w("ct.formMissing")} · {w("ct.ids")} {g.idsOnFile}/{Math.max(g.guestsListed, g.adults)}</Fact> : null}
      </dl>
      {g.collectPaise !== null ? (
        <div>
          <CollectBadge paise={g.collectPaise} label={inHouse ? w("ct.collectNow") : w("ct.collect")} paidLabel={w("ct.nothingToCollect")} />
          {g.collectPaise > 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">
              {g.balancePaise ? `${w("ct.balance")} ${formatINR(g.balancePaise, { decimals: 0 })}` : ""}{g.balancePaise && g.depositDuePaise ? " + " : ""}{g.depositDuePaise ? `${w("ct.deposit")} ${formatINR(g.depositDuePaise, { decimals: 0 })}` : ""}
            </p>
          ) : null}
          {g.pendingPaise ? <p className="text-sm text-muted-foreground">{formatINR(g.pendingPaise, { decimals: 0 })} {w("ct.waiting")}</p> : null}
        </div>
      ) : null}
      <ContactButtons phone={g.phone} callLabel={w("ct.call")} waLabel={w("ct.whatsapp")} />
      <div className="grid grid-cols-2 gap-2">
        {!inHouse && g.checkIn <= today ? <BigLink href={`/staff/caretaker/${g.code}/checkin`} tone="primary" icon={LogIn} className="col-span-2">{w("ct.checkin")}</BigLink> : null}
        {inHouse ? <BigLink href={`/staff/caretaker/${g.code}/checkout`} tone={g.checkOut <= today ? "primary" : "default"} icon={LogOut}>{w("ct.checkout")}</BigLink> : null}
        {inHouse || g.checkIn <= today ? <BigLink href={`/staff/caretaker/${g.code}/extras`} icon={Plus}>{w("ct.extras")}</BigLink> : null}
      </div>
    </li>
  );
}

function Group({ title, rows, w, lang, today, tone }: { title: string; rows: GuestCard[]; w: W; lang: Lang; today: string; tone?: "warn" }) {
  if (!rows.length) return null;
  return (
    <section className="space-y-2">
      <h2 className={tone === "warn" ? "flex items-center gap-2 text-lg font-bold text-destructive" : "text-lg font-bold"}>
        {tone === "warn" ? <AlertTriangle className="size-5" aria-hidden /> : null}{title} <span className="font-normal text-muted-foreground">({rows.length})</span>
      </h2>
      <ul className="space-y-3">{rows.map((g) => <Card key={g.code} g={g} w={w} lang={lang} today={today} />)}</ul>
    </section>
  );
}

// access: arrivalsBoard (booking.checkin)
export default async function CaretakerHome({ searchParams }: PageProps<"/staff/caretaker">) {
  const sp = await searchParams;
  const board = await arrivalsBoard.page(7);
  const { lang, w } = await staffWords();
  const t = board.today;
  const arrivals = board.arrivals;
  const leaving = board.inHouse.filter((g) => g.checkOut <= t);
  const staying = board.inHouse.filter((g) => g.checkOut > t);
  return (
    <div className="space-y-5">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">{w("ct.title")}</h1>
        <span className="text-muted-foreground">{dayLabel(lang, t)}</span>
      </div>
      {typeof sp.done === "string" ? <p role="status" className="rounded-xl bg-emerald-50 p-3 text-center text-lg font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">✓ {sp.done}</p> : null}
      <div className="grid grid-cols-2 gap-2">
        <BigLink href="/staff/incidents/new" icon={MessageSquareWarning} tone="quiet">{w("ct.report")}</BigLink>
        <BigLink href="/staff/rooms" icon={BedDouble} tone="quiet">{w("ct.rooms")}</BigLink>
      </div>
      <Group title={w("ct.overdue")} rows={board.overdue} w={w} lang={lang} today={t} tone="warn" />
      <Group title={w("ct.today")} rows={arrivals.filter((g) => g.checkIn === t)} w={w} lang={lang} today={t} />
      <Group title={w("ct.leavingToday")} rows={leaving} w={w} lang={lang} today={t} />
      <Group title={w("ct.inHouse")} rows={staying} w={w} lang={lang} today={t} />
      <Group title={w("ct.tomorrow")} rows={arrivals.filter((g) => g.when === "tomorrow")} w={w} lang={lang} today={t} />
      <Group title={w("ct.later")} rows={arrivals.filter((g) => g.when === "later")} w={w} lang={lang} today={t} />
      {!arrivals.length && !board.inHouse.length && !board.overdue.length ? <Empty>{w("app.none")}</Empty> : null}
      <SopPanel keys={[...SOP_CONTEXT.arrivals, ...SOP_CONTEXT.inHouse]} lang={lang} title={w("app.help")} />
      <Link href="/staff/today" className="block text-center text-sm text-muted-foreground underline">Today board</Link>
    </div>
  );
}
