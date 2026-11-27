import Link from "next/link";
import { prepSheet } from "@/server/kitchen/panel";
import { staffWords } from "@/lib/i18n/server";
import { DIET_WORD, MEAL_WORD, dayLabel, pick } from "@/lib/i18n/staff";
import { addDays } from "@/lib/format/dates";
import { PrintButton } from "@/components/staff/client";
import { Empty } from "@/components/staff/ui";

// access: prepSheet (kitchen.read)
export default async function Prep({ searchParams }: PageProps<"/staff/kitchen/prep">) {
  const sp = await searchParams;
  const s = await prepSheet.page(typeof sp.date === "string" ? sp.date : undefined);
  const { lang, w } = await staffWords();
  const diet = (d: Record<string, number>) => Object.entries(d).filter(([, n]) => n > 0).map(([k, n]) => `${pick(lang, DIET_WORD[k], k)} ${n}`).join(" · ");
  return (
    <div className="space-y-4 print:text-black">
      <div className="flex items-center justify-between gap-2 print:hidden">
        <Link href={`/staff/kitchen/prep?date=${addDays(s.date, -1)}`} className="grid min-h-12 min-w-12 place-items-center rounded-xl border-2 bg-card text-xl">‹</Link>
        <PrintButton label={w("kt.print")} />
        <Link href={`/staff/kitchen/prep?date=${addDays(s.date, 1)}`} className="grid min-h-12 min-w-12 place-items-center rounded-xl border-2 bg-card text-xl">›</Link>
      </div>
      <h1 className="text-2xl font-bold">{w("kt.prep")} · {dayLabel(lang, s.date)}</h1>
      {s.meals.length === 0 ? <Empty>{w("app.none")}</Empty> : s.meals.map((m) => (
        <section key={m.meal} className="break-inside-avoid space-y-2 rounded-2xl border-2 bg-card p-4 print:rounded-none print:border-black">
          <h2 className="flex items-baseline justify-between text-xl font-bold">{pick(lang, MEAL_WORD[m.meal])}<span className="text-base">{w("kt.serving")} {m.time}</span></h2>
          <p className="text-3xl font-bold tabular-nums">{m.adults + m.children} <span className="text-base font-medium">({m.adults} {w("ct.adults")}{m.children ? `, ${m.children} ${w("ct.children")}` : ""})</span></p>
          <p className="text-lg font-semibold">{diet(m.diets)}</p>
          <p className="text-sm">{w("kt.package")}: {Object.entries(m.packages).map(([k, n]) => `${k} × ${n}`).join(", ")}</p>
          {m.allergies.length ? <ul className="rounded-lg bg-destructive/10 p-2 font-semibold text-destructive print:border print:border-black print:bg-transparent print:text-black">{m.allergies.map((a, i) => <li key={i}>⚠ {a.code ? `${a.code}: ` : ""}{a.text}</li>)}</ul> : null}
          <table className="w-full text-sm">
            <tbody className="divide-y">
              {m.bookings.map((b, i) => (
                <tr key={i}><td className="py-1 pr-2 font-medium">{b.homes || b.code}</td><td className="py-1 tabular-nums">{b.adults}+{b.children}</td><td className="py-1">{diet(b.diets)}{b.note ? ` · ${b.note}` : ""}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
