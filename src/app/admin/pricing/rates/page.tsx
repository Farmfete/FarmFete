import { pricingSetup } from "@/server/pricing/admin";
import { paiseToRupeeString } from "@/lib/format/money";
import { ActionButton, ActionForm, Checkbox, Field, Select } from "@/components/forms/form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { capAction, deleteRuleAction, ratePlanAction, ruleAction, unitRateAction } from "../actions";

type Setup = Awaited<ReturnType<typeof pricingSetup.page>>;
type Rule = Setup["rules"][number];
const r = (p: number | null | undefined) => (p == null ? "" : paiseToRupeeString(p));
const pc = (bp: number | null | undefined) => (bp == null ? "" : String(bp / 100));
const CHANNEL_OPTS = [{ value: "", label: "Every channel" }, { value: "DIRECT", label: "Direct only" }, { value: "OTA", label: "OTA only" }, { value: "CORPORATE", label: "Corporate only" }];

function Section({ title, description, children }: { title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">{title}</CardTitle>{description ? <CardDescription>{description}</CardDescription> : null}</CardHeader>
      <CardContent className="space-y-6">{children}</CardContent>
    </Card>
  );
}

function RuleForm({ rule, kind }: { rule?: Rule; kind: Rule["kind"] }) {
  return (
    <ActionForm action={ruleAction.bind(null, rule?.id ?? null, kind)} submitLabel={rule ? "Save" : "Add tier"} resetOnSuccess={!rule} className="grid items-end gap-3 sm:grid-cols-6">
      <Field name="name" label="Name" defaultValue={rule?.name ?? (kind === "LENGTH_OF_STAY" ? "" : kind)} className="sm:col-span-2" required />
      {kind === "OCCUPANCY" ? <Field name="threshold" label="When booked ≥ (%)" type="number" step="1" min={1} max={100} defaultValue={pc(rule?.thresholdBp)} required /> : null}
      {kind === "LAST_MINUTE" ? <Field name="days" label="Check-in within (days)" type="number" min={0} defaultValue={rule?.days ?? 3} hint="Fewer than this many days away" required /> : null}
      {kind === "EARLY_BIRD" ? <Field name="days" label="Booked more than (days) ahead" type="number" min={0} defaultValue={rule?.days ?? 60} required /> : null}
      {kind === "LENGTH_OF_STAY" ? <Field name="minNights" label="Stays of (nights)+" type="number" min={2} defaultValue={rule?.minNights ?? ""} required /> : null}
      {kind === "REPEAT_GUEST" ? <Field name="minStays" label="From the guest's stay no." type="number" min={2} defaultValue={rule?.minStays ?? ""} hint="2 = their second stay; the highest tier reached applies" required /> : null}
      <Field name="adjust" label="Adjust (%)" type="number" step="0.5" defaultValue={pc(rule?.adjustBp)} hint="−10 = 10% off" required />
      <Select name="channel" label="Channel" defaultValue={rule?.channel ?? ""} options={CHANNEL_OPTS} />
      <div className="flex items-center gap-4 pb-2"><Checkbox name="isActive" label="On" defaultChecked={rule?.isActive ?? true} /></div>
    </ActionForm>
  );
}

// access: pricingSetup (pricing.read); edits post to pricing.manage ops (Owner)
export default async function RatesAndRules() {
  const setup = await pricingSetup.page();
  const ruleOf = (k: Rule["kind"]) => setup.rules.filter((x) => x.kind === k);
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Section title="Unit rates (layers 1, 2, 7, 10)" description="Nightly rate per unit, Friday/Saturday/Sunday rates (leave blank to use the base), extra-guest charges above base occupancy, and the floor and ceiling no rule can cross. Prices are before GST.">
        {setup.units.map((u) => {
          const stay = u.unitRates.find((x) => x.kind === "STAY");
          const event = u.unitRates.find((x) => x.kind === "DAY_EVENT");
          return (
            <div key={u.id} className="space-y-3 border-b pb-6 last:border-0 last:pb-0">
              <h3 className="flex flex-wrap items-center gap-2 font-medium">
                {u.name}
                <span className="text-xs font-normal text-muted-foreground">base occupancy {u.baseOccupancy}, sleeps {u.maxOccupancy}</span>
                {!u.isActive ? <Badge variant="secondary">Inactive</Badge> : null}
                {stay?.sourceDocument?.includes("PLACEHOLDER") ? <Badge variant="outline">Placeholder rates</Badge> : null}
              </h3>
              <ActionForm action={unitRateAction.bind(null, u.id, "STAY")} className="grid gap-3 sm:grid-cols-4">
                <Field name="base" label="Base / night (₹)" inputMode="decimal" defaultValue={r(stay?.basePaise)} required />
                <Field name="fri" label="Friday (₹)" inputMode="decimal" defaultValue={r(stay?.friPaise)} />
                <Field name="sat" label="Saturday (₹)" inputMode="decimal" defaultValue={r(stay?.satPaise)} />
                <Field name="sun" label="Sunday (₹)" inputMode="decimal" defaultValue={r(stay?.sunPaise)} />
                <Field name="extraAdult" label="Extra adult / night" inputMode="decimal" defaultValue={r(stay?.extraAdultPaise ?? 0)} />
                <Field name="extraChild" label="Extra child (5–9) / night" inputMode="decimal" defaultValue={r(stay?.extraChildPaise ?? 0)} />
                <Field name="pet" label="Pet / night" inputMode="decimal" defaultValue={r(stay?.petPaise ?? 0)} />
                <div />
                <Field name="floor" label="Floor (₹)" inputMode="decimal" defaultValue={r(stay?.floorPaise)} hint="Lowest nightly rate after rules and promos" />
                <Field name="ceiling" label="Ceiling (₹)" inputMode="decimal" defaultValue={r(stay?.ceilingPaise)} hint="Highest nightly rate" />
              </ActionForm>
              {u.kind === "WHOLE_PROPERTY" || event ? (
                <details className="rounded-md border p-3">
                  <summary className="cursor-pointer text-sm font-medium">Day-event rate{event ? `: ₹${r(event.basePaise)} / day` : " (not set)"}</summary>
                  <ActionForm action={unitRateAction.bind(null, u.id, "DAY_EVENT")} className="mt-3 grid gap-3 sm:grid-cols-4">
                    <Field name="base" label="Per day (₹)" inputMode="decimal" defaultValue={r(event?.basePaise)} required />
                    <Field name="fri" label="Friday (₹)" inputMode="decimal" defaultValue={r(event?.friPaise)} />
                    <Field name="sat" label="Saturday (₹)" inputMode="decimal" defaultValue={r(event?.satPaise)} />
                    <Field name="sun" label="Sunday (₹)" inputMode="decimal" defaultValue={r(event?.sunPaise)} />
                    <Field name="extraAdult" label="Per guest above base (₹)" inputMode="decimal" defaultValue={r(event?.extraAdultPaise ?? 0)} />
                    <Field name="floor" label="Floor (₹)" inputMode="decimal" defaultValue={r(event?.floorPaise)} />
                    <Field name="ceiling" label="Ceiling (₹)" inputMode="decimal" defaultValue={r(event?.ceilingPaise)} />
                  </ActionForm>
                </details>
              ) : null}
            </div>
          );
        })}
      </Section>

      <Section title="Channel rate plans" description="Each channel prices on top of the unit rate. Direct (your website and phone) must stay the cheapest; saving a plan below Direct is refused.">
        {setup.ratePlans.map((p) => (
          <ActionForm key={p.id} action={ratePlanAction.bind(null, p.id)} className="grid items-end gap-3 sm:grid-cols-4">
            <Field name="name" label={`${p.channel === "DIRECT" ? "Direct" : p.channel === "OTA" ? "OTA" : "Corporate"} plan name`} defaultValue={p.name} required />
            <Field name="adjust" label="Above direct (%)" type="number" step="0.5" defaultValue={pc(p.adjustBp)} readOnly={p.channel === "DIRECT"} hint={p.channel === "DIRECT" ? "The reference: 0%" : p.channel === "OTA" ? "Covers OTA commission" : undefined} />
            <div className="pb-2"><Checkbox name="isActive" label="Active" defaultChecked={p.isActive} /></div>
          </ActionForm>
        ))}
      </Section>

      <Section title="Demand and timing rules (layers 4–6)" description="Percentages apply in order: occupancy, then lead time, then length of stay. Each rule must stay within its guard-rails (−50% to +50%).">
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Occupancy (layer 4)</h3>
          <p className="text-xs text-muted-foreground">Counted per night across all cottages: bookings, holds and channel stays. Blocks don&apos;t count as demand.</p>
          {ruleOf("OCCUPANCY").map((x) => <RuleForm key={x.id} rule={x} kind="OCCUPANCY" />)}
        </div>
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Lead time (layer 5)</h3>
          {ruleOf("LAST_MINUTE").map((x) => <RuleForm key={x.id} rule={x} kind="LAST_MINUTE" />)}
          {ruleOf("EARLY_BIRD").map((x) => <RuleForm key={x.id} rule={x} kind="EARLY_BIRD" />)}
        </div>
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Length of stay (layer 6)</h3>
          <p className="text-xs text-muted-foreground">Only the highest tier a stay reaches applies.</p>
          {ruleOf("LENGTH_OF_STAY").map((x) => (
            <div key={x.id} className="space-y-1">
              <RuleForm rule={x} kind="LENGTH_OF_STAY" />
              <ActionButton action={deleteRuleAction.bind(null, x.id)} label="Remove tier" confirm={`Remove “${x.name}”?`} />
            </div>
          ))}
          <details className="rounded-md border p-3"><summary className="cursor-pointer text-sm">Add a tier</summary><div className="mt-3"><RuleForm kind="LENGTH_OF_STAY" /></div></details>
        </div>
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Repeat guest (layer 9)</h3>
          <p className="text-xs text-muted-foreground">Guests are recognised by phone; their completed stays are counted (merged duplicates count once). The highest tier reached applies, on the room nights, never below the floor.</p>
          {ruleOf("REPEAT_GUEST").map((x) => <RuleForm key={x.id} rule={x} kind="REPEAT_GUEST" />)}
          <details className="rounded-md border p-3"><summary className="cursor-pointer text-sm">Add a tier</summary><div className="mt-3"><RuleForm kind="REPEAT_GUEST" /></div></details>
        </div>
      </Section>

      <Section title="Manual discounts" description="When a manager places a hold, they can lower the price with a reason, up to this share of the stay. You can go further; every manual change is recorded with its reason.">
        <ActionForm action={capAction} className="grid items-end gap-3 sm:grid-cols-4">
          <Field name="cap" label="Manager's limit (%)" type="number" min={0} max={100} step="0.5" defaultValue={pc(setup.property.managerDiscountCapBp)} required />
        </ActionForm>
      </Section>
    </div>
  );
}
