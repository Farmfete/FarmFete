import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { checkInSheet } from "@/server/caretaker/desk";
import { addOnList } from "@/server/property/addons";
import { staffWords } from "@/lib/i18n/server";
import { MEAL_WORD, dayLabel, pick } from "@/lib/i18n/staff";
import { addDays } from "@/lib/format/dates";
import { formatINR } from "@/lib/format/money";
import { addExtraAction, extraMealAction } from "@/app/actions/staff";
import { BigForm, Choice, Stepper } from "@/components/staff/client";
import { Step } from "@/components/staff/ui";
import { SopPanel } from "@/components/staff/sop-panel";

// access: checkInSheet (booking.checkin); addOnList (pricing.read, falls back to none); posts to guarded ops
export default async function Extras({ params }: PageProps<"/staff/caretaker/[code]/extras">) {
  const { code } = await params;
  const s = await checkInSheet.page(code);
  const { lang, w } = await staffWords();
  const addOns = await addOnList.page().then((x) => x.filter((a) => a.isActive)).catch(() => []);
  const days: string[] = [];
  for (let d = s.checkIn; d <= s.checkOut; d = addDays(d, 1)) days.push(d);
  return (
    <div className="space-y-4">
      <Link href="/staff/caretaker" className="inline-flex min-h-11 items-center gap-1 text-base text-muted-foreground"><ArrowLeft className="size-5" aria-hidden />{w("app.back")}</Link>
      <h1 className="text-2xl font-bold">{w("ex.title")}: {s.name}</h1>
      <p className="text-muted-foreground">{s.code} · {s.units.join(", ")}</p>
      <Step n={1} title={w("ex.addOns")}>
        <ul className="space-y-3">
          {addOns.map((a) => (
            <li key={a.id} className="rounded-xl border-2 p-3">
              <p className="text-lg font-semibold">{a.name}</p>
              <p className="mb-2 text-sm text-muted-foreground">{formatINR(a.pricePaise, { decimals: 0 })} + GST {a.priceType === "PER_PERSON" ? "/ person" : a.priceType === "PER_NIGHT" ? "/ night" : ""}</p>
              <BigForm action={addExtraAction.bind(null, s.code, a.id)} submit={w("ex.add")} tone="default">
                <Stepper name="qty" label="×" value={1} min={1} max={20} />
              </BigForm>
            </li>
          ))}
        </ul>
      </Step>
      <Step n={2} title={w("ex.meal")}>
        <BigForm action={extraMealAction.bind(null, s.code)} submit={w("ex.tellKitchen")} reset>
          <p className="font-medium">{w("ex.day")}</p>
          <Choice name="date" options={days.map((d) => ({ value: d, label: dayLabel(lang, d) }))} />
          <p className="font-medium">{w("ex.which")}</p>
          <Choice name="mealType" value="DINNER" options={["BREAKFAST", "LUNCH", "SNACKS", "DINNER", "BBQ"].map((m) => ({ value: m, label: pick(lang, MEAL_WORD[m]) }))} />
          <Stepper name="adults" label={w("ct.adults")} value={1} />
          <Stepper name="children" label={w("ct.children")} value={0} />
          <label className="block space-y-1"><span className="font-medium">{w("co.note")}</span><input name="note" className="h-14 w-full rounded-xl border-2 bg-card px-3 text-lg" /></label>
        </BigForm>
      </Step>
      <SopPanel keys={["extras-on-the-spot"]} lang={lang} title={w("app.help")} booking={s.code} />
    </div>
  );
}
