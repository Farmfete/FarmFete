import { seasonList } from "@/server/pricing/admin";
import { addDays, formatDate, todayLocal } from "@/lib/format/dates";
import { formatINR, paiseToRupeeString } from "@/lib/format/money";
import { ActionButton, ActionForm, Checkbox, Field, Select } from "@/components/forms/form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { deleteSeasonAction, holidaysAction, seasonAction, stayRuleAction, stayRuleToggleAction } from "../actions";

type Data = Awaited<ReturnType<typeof seasonList.page>>;
type Season = Data["seasons"][number];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const KINDS = [["FESTIVAL", "Festival"], ["LONG_WEEKEND", "Long weekend"], ["PEAK", "Peak season"], ["OFF_SEASON", "Off-season"], ["SPECIAL", "Special date"]] as const;
const kindLabel = (k: string) => KINDS.find(([v]) => v === k)?.[1] ?? k;
const effect = (s: Pick<Season, "adjustType" | "adjustValue">) =>
  s.adjustType === "PERCENT" ? `${s.adjustValue > 0 ? "+" : ""}${s.adjustValue / 100}%` : s.adjustType === "AMOUNT" ? `${s.adjustValue >= 0 ? "+" : "−"}${formatINR(Math.abs(s.adjustValue))} / night` : `${formatINR(s.adjustValue)} / night`;
const valueField = (s: Season) => (s.adjustType === "PERCENT" ? String(s.adjustValue / 100) : `${s.adjustValue < 0 ? "-" : ""}${paiseToRupeeString(Math.abs(s.adjustValue))}`);

function SeasonFields({ s, units }: { s?: Season; units: Data["units"] }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field name="name" label="Name" defaultValue={s?.name ?? ""} placeholder="e.g. Monsoon peak" required />
        <Select name="kind" label="Type" defaultValue={s?.kind ?? "PEAK"} options={KINDS.map(([value, label]) => ({ value, label }))} />
        <Select name="unitId" label="Units" defaultValue={s?.unitId ?? ""} options={[{ value: "", label: "All units" }, ...units.map((u) => ({ value: u.id, label: u.name }))]} />
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field name="firstNight" label="First night" type="date" defaultValue={s ? iso(s.startDate) : ""} required />
        <Field name="lastNight" label="Last night" type="date" defaultValue={s ? addDays(iso(s.endDate), -1) : ""} required />
        <Select name="adjustType" label="Adjust by" defaultValue={s?.adjustType ?? "PERCENT"} options={[{ value: "PERCENT", label: "Percentage (%)" }, { value: "AMOUNT", label: "Amount per night (₹ ±)" }, { value: "FIXED", label: "Fixed nightly rate (₹)" }]} />
        <Field name="value" label="Value" defaultValue={s ? valueField(s) : ""} placeholder="20, -15, 2500" required />
      </div>
      <div className="grid items-end gap-3 sm:grid-cols-4">
        <Field name="minNights" label="Minimum stay (nights)" type="number" min={1} max={30} defaultValue={s?.minNights ?? ""} />
        <Field name="priority" label="Priority" type="number" min={0} max={10} defaultValue={s?.priority ?? 0} hint="Where seasons overlap, the higher one wins" />
        <Field name="note" label="Note" defaultValue={s?.note ?? ""} />
        <div className="pb-2"><Checkbox name="isActive" label="Active" defaultChecked={s?.isActive ?? true} /></div>
      </div>
    </>
  );
}

// access: seasonList (pricing.read); edits post to pricing.manage ops (Owner)
export default async function Seasons() {
  const data = await seasonList.page();
  const today = todayLocal();
  const weekly = data.seasons.filter((s) => s.source.startsWith("week:") && iso(s.endDate) > today);
  const seasons = data.seasons.filter((s) => !s.source.startsWith("week:"));
  const upcoming = seasons.filter((s) => iso(s.endDate) > today);
  const past = seasons.filter((s) => iso(s.endDate) <= today);
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle className="text-base">Seasons and special dates (layer 3)</CardTitle>
            <CardDescription>One season applies per night: the highest priority, then the shortest. Indian holidays for 2026–2027 are pre-loaded from the central government list; their uplifts are placeholders, and festival dates that follow the moon can move by a day.</CardDescription>
          </div>
          <ActionButton action={holidaysAction} label="Re-load missing holidays" />
        </CardHeader>
        <CardContent className="space-y-3">
          <ul className="divide-y rounded-md border">
            {upcoming.map((s) => (
              <li key={s.id}>
                <details>
                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 p-3">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{s.name}</span>
                      <Badge variant="outline">{kindLabel(s.kind)}</Badge>
                      {!s.isActive ? <Badge variant="secondary">Off</Badge> : null}
                      {s.source.startsWith("holidays:") ? <Badge variant="secondary">Pre-loaded</Badge> : null}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {formatDate(iso(s.startDate))} → {formatDate(addDays(iso(s.endDate), -1))} · <span className="text-foreground">{effect(s)}</span>
                      {s.minNights && s.minNights > 1 ? ` · ${s.minNights}-night minimum` : ""}{s.unit ? ` · ${s.unit.name}` : ""}
                      <span className="ml-3 rounded-md border px-2 py-0.5 text-xs text-foreground">Edit</span>
                    </span>
                  </summary>
                  <div className="space-y-3 border-t p-3">
                    {s.note ? <p className="text-xs text-muted-foreground">{s.note}</p> : null}
                    <ActionForm action={seasonAction.bind(null, s.id)}><SeasonFields s={s} units={data.units} /></ActionForm>
                    <ActionButton action={deleteSeasonAction.bind(null, s.id)} label="Delete" danger confirm={`Delete “${s.name}”? Holds and bookings already priced keep their price.`} />
                  </div>
                </details>
              </li>
            ))}
            {upcoming.length === 0 ? <li className="p-3 text-sm text-muted-foreground">No upcoming seasons.</li> : null}
          </ul>
          {weekly.length ? <p className="text-sm text-muted-foreground">{weekly.length} week{weekly.length === 1 ? "" : "s"} have their own price change; see <a className="underline" href="/admin/pricing/weeks">Week by week</a>.</p> : null}
          {past.length ? <p className="text-xs text-muted-foreground">{past.length} past season{past.length === 1 ? "" : "s"} hidden.</p> : null}
          <details className="rounded-md border p-3">
            <summary className="cursor-pointer text-sm font-medium">Add a season or special date</summary>
            <div className="mt-3"><ActionForm action={seasonAction.bind(null, null)} submitLabel="Add" resetOnSuccess><SeasonFields units={data.units} /></ActionForm></div>
          </details>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Minimum stay and closed dates</CardTitle>
          <CardDescription>
            Rules for a date range (or always), optionally only on some weekdays, e.g. “no Saturday check-ins”. A stay must meet the longest minimum of any night it covers.
            Staff can still hold dates against a rule by giving a reason; the website can&apos;t.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <ul className="divide-y rounded-md border">
            {data.stayRules.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="space-y-0.5">
                  <p className="flex flex-wrap items-center gap-2 font-medium">{r.name}{!r.isActive ? <Badge variant="secondary">Off</Badge> : null}</p>
                  <p className="text-sm text-muted-foreground">
                    {[r.minNights ? `${r.minNights}-night minimum` : null, r.closedToArrival ? "no check-ins" : null, r.closedToDeparture ? "no check-outs" : null].filter(Boolean).join(", ")}
                    {r.weekdays.length ? ` on ${r.weekdays.map((w) => WD[w]).join(", ")}` : ""}
                    {r.startDate || r.endDate ? ` · ${r.startDate ? formatDate(iso(r.startDate)) : "…"} → ${r.endDate ? formatDate(addDays(iso(r.endDate), -1)) : "…"}` : " · always"}
                    {r.unit ? ` · ${r.unit.name}` : ""}
                  </p>
                  <p className="text-xs text-muted-foreground">Reason: {r.reason}</p>
                </div>
                <ActionButton action={stayRuleToggleAction.bind(null, r.id, !r.isActive)} label={r.isActive ? "Switch off" : "Switch on"} />
              </li>
            ))}
            {data.stayRules.length === 0 ? <li className="p-3 text-sm text-muted-foreground">No rules.</li> : null}
          </ul>
          <details className="rounded-md border p-3">
            <summary className="cursor-pointer text-sm font-medium">Add a rule</summary>
            <ActionForm action={stayRuleAction} submitLabel="Add rule" resetOnSuccess className="mt-3 space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field name="name" label="Name" placeholder="e.g. 2-night minimum in December" required />
                <Select name="unitId" label="Units" options={[{ value: "", label: "All units" }, ...data.units.map((u) => ({ value: u.id, label: u.name }))]} />
                <Field name="minNights" label="Minimum stay (nights)" type="number" min={2} max={30} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field name="firstNight" label="From (optional)" type="date" />
                <Field name="lastNight" label="Until (optional)" type="date" />
              </div>
              <fieldset className="space-y-1">
                <legend className="text-sm font-medium">Only on (leave all unticked for every day)</legend>
                <div className="flex flex-wrap gap-3">{WD.map((d, i) => <Checkbox key={d} name="weekdays" value={String(i)} label={d} />)}</div>
              </fieldset>
              <div className="flex flex-wrap gap-6">
                <Checkbox name="closedToArrival" label="No check-ins on these days" />
                <Checkbox name="closedToDeparture" label="No check-outs on these days" />
              </div>
              <Field name="reason" label="Reason" required />
            </ActionForm>
          </details>
        </CardContent>
      </Card>
    </div>
  );
}
