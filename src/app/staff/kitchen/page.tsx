import Link from "next/link";
import { mealCalendar, MEAL_ORDER } from "@/server/kitchen/panel";
import { myAlerts } from "@/server/notify/staff-alerts";
import { staffWords } from "@/lib/i18n/server";
import { DIET_WORD, MEAL_WORD, dayLabel, pick } from "@/lib/i18n/staff";
import { SOP_CONTEXT } from "@/lib/sop/actions";
import { addDays, formatDateTime } from "@/lib/format/dates";
import { acknowledgeAction } from "@/app/actions/alerts";
import { BigForm } from "@/components/staff/client";
import { BigLink, Empty } from "@/components/staff/ui";
import { SopPanel } from "@/components/staff/sop-panel";
import { cn } from "@/lib/utils";

const DIET_TONE: Record<string, string> = { VEG: "bg-emerald-100 text-emerald-900", NON_VEG: "bg-red-100 text-red-900", JAIN: "bg-amber-100 text-amber-900", VEGAN: "bg-lime-100 text-lime-900", EGGETARIAN: "bg-yellow-100 text-yellow-900", UNSPECIFIED: "bg-muted text-foreground" };

// access: mealCalendar (kitchen.read); myAlerts (people.self, own alerts only)
export default async function Kitchen({ searchParams }: PageProps<"/staff/kitchen">) {
  const sp = await searchParams;
  const cal = await mealCalendar.page(typeof sp.from === "string" ? sp.from : undefined, 7);
  const open = await myAlerts.page("open");
  const { lang, w } = await staffWords();
  const days = Array.from({ length: cal.days }, (_, i) => addDays(cal.from, i));
  const day = typeof sp.day === "string" && days.includes(sp.day) ? sp.day : days[0];
  const rows = cal.rows.filter((r) => r.date === day);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{w("kt.title")}</h1>

      {open.length ? (
        <section className="space-y-2 rounded-2xl border-2 border-amber-500 bg-amber-50 p-3 dark:bg-amber-950/40">
          <h2 className="text-lg font-bold">{w("kt.alerts")} ({open.length})</h2>
          <ul className="space-y-2">
            {open.slice(0, 10).map((a) => (
              <li key={a.id} className="space-y-2 rounded-xl bg-card p-3">
                <p className="font-semibold">{a.subject}</p>
                {a.preview ? <p className="whitespace-pre-line text-base">{a.preview}</p> : null}
                <p className="text-xs text-muted-foreground">{formatDateTime(a.createdAt)}{a.bookingCode ? ` · ${a.bookingCode}` : ""}</p>
                <BigForm action={acknowledgeAction.bind(null, "/staff", a.id)} submit={`✓ ${w("kt.ack")}`} tone="default" />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <nav aria-label={w("kt.days")} className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1">
        {days.map((d) => (
          <Link key={d} href={`/staff/kitchen?day=${d}`} aria-current={d === day ? "date" : undefined}
            className={cn("flex min-h-14 min-w-20 shrink-0 flex-col items-center justify-center rounded-xl border-2 px-2 text-sm font-semibold", d === day ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
            {dayLabel(lang, d)}
            <span className="text-xs font-normal">{cal.rows.filter((r) => r.date === d).reduce((s, r) => s + r.adults + r.children, 0)} 🍽</span>
          </Link>
        ))}
      </nav>
      <BigLink href={`/staff/kitchen/prep?date=${day}`} tone="quiet">{w("kt.prep")} · {dayLabel(lang, day)}</BigLink>

      {rows.length === 0 ? <Empty>{w("app.none")}</Empty> : MEAL_ORDER.map((meal) => {
        const list = rows.filter((r) => r.meal === meal);
        if (!list.length) return null;
        return (
          <section key={meal} className="space-y-2">
            <h2 className="flex items-baseline justify-between text-xl font-bold">{pick(lang, MEAL_WORD[meal])}<span className="text-base font-medium text-muted-foreground">{w("kt.serving")} {list[0].time}</span></h2>
            <ul className="space-y-2">
              {list.map((r) => (
                <li key={r.id} className="space-y-2 rounded-2xl border-2 bg-card p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-lg font-semibold">{r.homes || "—"}</p>
                      <p className="text-sm text-muted-foreground">{r.bookingCode}{r.leadGuest ? ` · ${r.leadGuest}` : ""}</p>
                    </div>
                    <p className="text-right"><span className="text-2xl font-bold tabular-nums">{r.adults}</span> <span className="text-sm">{w("ct.adults")}</span>{r.children ? <><br /><span className="text-xl font-bold tabular-nums">{r.children}</span> <span className="text-sm">{w("ct.children")}</span></> : null}</p>
                  </div>
                  <p className="flex flex-wrap gap-1">{Object.entries(r.diets).filter(([, n]) => n > 0).map(([k, n]) => <span key={k} className={cn("rounded-full px-3 py-1 text-sm font-semibold", DIET_TONE[k] ?? "bg-muted")}>{pick(lang, DIET_WORD[k], k)} {n}</span>)}</p>
                  {r.package ? <p className="text-sm">{w("kt.package")}: <strong>{r.package}</strong>{r.time !== list[0].time ? ` · ${r.time}` : ""}</p> : null}
                  {r.allergies.length ? <p className="rounded-lg bg-destructive/10 p-2 font-semibold text-destructive">⚠ {w("kt.allergy")}: {r.allergies.join("; ")}</p> : null}
                  {r.note ? <p className="text-sm italic">{r.note}</p> : null}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <SopPanel keys={SOP_CONTEXT.kitchen} lang={lang} title={w("app.help")} />
    </div>
  );
}
