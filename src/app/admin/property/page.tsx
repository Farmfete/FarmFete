import { propertySettings } from "@/server/property/settings";
import { connectionStatus } from "@/server/property/connections";
import { maskAccount } from "@/lib/format/india";
import { googleMapsUrl, osmEmbedUrl } from "@/lib/format/map";
import { formatDateTime } from "@/lib/format/dates";
import { ActionButton, ActionForm, Checkbox, Field, Select, TextArea } from "@/components/forms/form";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  approveCancellationAction, bankAction, cancellationAction, detailsAction, gstAction, houseRulesAction, locationAction, timesAction, paymentsAction,
} from "./actions";

type Tier = { daysBefore: number; refundPercent: number };

function Section({ id, title, description, children }: { id: string; title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card id={id} className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

// access: propertySettings (property.manage, Owner only)
export default async function PropertySettings() {
  const { property: p, entity: e, houseRules, cancellation } = await propertySettings.page();
  const conn = await connectionStatus.page();
  const pin = p.latitude != null && p.longitude != null ? { lat: Number(p.latitude), lng: Number(p.longitude) } : null;
  const cxl = cancellation.latest;
  const tiers: Tier[] = ((cxl?.rules as { tiers?: Tier[] } | null)?.tiers ?? []);
  const tierRows = [...tiers, ...Array.from({ length: Math.max(0, 4 - tiers.length) }, () => null)];
  const nrDiscount = (cxl?.rules as { nonRefundableDiscountPercent?: number | null } | null)?.nonRefundableDiscountPercent;
  const sections = [["details", "Details"], ["location", "Map"], ["times", "Times"], ["rules", "House rules"], ["cancellation", "Cancellation"], ["gst", "GST"], ["bank", "Bank & UPI"]];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Property settings" subtitle={`${p.name} · only you (the owner) can change these`} />
      <nav aria-label="Sections" className="flex flex-wrap gap-2 text-sm">
        {sections.map(([id, label]) => <a key={id} href={`#${id}`} className="rounded-full border px-3 py-1 text-muted-foreground hover:bg-accent">{label}</a>)}
      </nav>

      <Section id="details" title="Details" description="Shown on the website, confirmations and invoices.">
        <ActionForm action={detailsAction}>
          <Field name="name" label="Property name" defaultValue={p.name} required />
          <Field name="addressLine1" label="Address" defaultValue={p.addressLine1} required />
          <Field name="addressLine2" label="Address line 2" defaultValue={p.addressLine2 ?? ""} />
          <div className="grid gap-4 sm:grid-cols-3">
            <Field name="city" label="City / village" defaultValue={p.city} required />
            <Field name="state" label="State" defaultValue={p.state} required />
            <Field name="pincode" label="Pincode" inputMode="numeric" defaultValue={p.pincode} required />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field name="phone" label="Phone" type="tel" defaultValue={p.phone} required />
            <Field name="email" label="Email" type="email" defaultValue={p.email} required />
          </div>
        </ActionForm>
      </Section>

      <Section id="location" title="Map pin" description="Paste a Google Maps link or coordinates (e.g. 18.9105, 73.3197). Guests get directions from this.">
        <div className="space-y-4">
          {pin ? (
            <div className="space-y-2">
              <iframe title={`Map of ${p.name}`} src={osmEmbedUrl(pin)} className="h-64 w-full rounded-md border" loading="lazy" />
              <p className="text-xs text-muted-foreground">
                {pin.lat.toFixed(5)}, {pin.lng.toFixed(5)} · <a className="underline" href={p.mapUrl ?? googleMapsUrl(pin)} target="_blank" rel="noreferrer">Open in Google Maps</a>
              </p>
            </div>
          ) : <p className="text-sm text-muted-foreground">No pin yet.</p>}
          <ActionForm action={locationAction} submitLabel="Save pin">
            <Field name="pin" label="Google Maps link or coordinates" defaultValue={p.mapUrl ?? (pin ? `${pin.lat}, ${pin.lng}` : "")} required />
          </ActionForm>
        </div>
      </Section>

      <Section id="times" title="Check-in and check-out" description="Applies to new holds and bookings. The turnover buffer is cleaning time between a check-out and the next check-in.">
        <ActionForm action={timesAction}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field name="checkInTime" label="Check-in from" type="time" defaultValue={p.checkInTime} required />
            <Field name="checkOutTime" label="Check-out by" type="time" defaultValue={p.checkOutTime} required />
            <Field name="turnoverBufferMinutes" label="Turnover buffer (minutes)" type="number" min={0} max={720} step={15} defaultValue={p.turnoverBufferMinutes} required />
          </div>
        </ActionForm>
      </Section>

      <Section id="connections" title="Connections" description="Whether online payments, SMS codes and emails are switched on. Keys are set in Vercel, never here; this only shows if they are there.">
        <div className="grid gap-4 md:grid-cols-3">
          {([["Online payments (Razorpay)", conn.payments], ["Sign-in codes by SMS (MSG91)", conn.sms], ["Email (Resend)", conn.email]] as const).map(([name, c]) => (
            <div key={name} className="space-y-2 rounded-md border p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">{name}</p>
                <Badge variant={c.status === "live" ? "default" : c.status === "test" ? "secondary" : "outline"}>{c.status === "live" ? "Live" : c.status === "test" ? "Test mode" : "Off"}</Badge>
              </div>
              <ul className="space-y-1 text-xs">
                {c.checklist.map((i) => <li key={i.text} className="flex gap-1.5"><span aria-hidden className={i.done ? "text-primary" : "text-muted-foreground"}>{i.done ? "✓" : "○"}</span><span className={i.done ? "text-muted-foreground" : ""}>{i.text}</span></li>)}
              </ul>
              {"lastPaidAt" in c && c.lastPaidAt ? <p className="text-xs text-muted-foreground">Last online payment: {formatDateTime(c.lastPaidAt)}</p> : null}
            </div>
          ))}
        </div>
      </Section>
      <Section id="payments" title="Online payments" description="Checkout takes the advance (or the full amount) through Razorpay. The balance link and reminders go out automatically. Changes apply to new bookings.">
        <ActionForm action={paymentsAction}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field name="advancePercent" label="Advance to confirm (%)" type="number" min={0} max={100} defaultValue={p.advancePercentBp / 100} hint="0 = guests pay in full" required />
            <Field name="checkoutHoldMinutes" label="Hold while paying (minutes)" type="number" min={5} max={60} defaultValue={p.checkoutHoldMinutes} required />
            <Field name="preArrivalOpensDays" label="Arrival form opens (days before)" type="number" min={0} max={60} defaultValue={p.preArrivalOpensDays} required />
            <Field name="balanceLinkDaysBefore" label="Balance link (days before)" type="number" min={0} max={60} defaultValue={p.balanceLinkDaysBefore} required />
            <Field name="balanceReminderDays" label="Reminders (days before)" defaultValue={p.balanceReminderDays.join(", ")} hint="e.g. 3, 1" />
          </div>
        </ActionForm>
      </Section>

      <Section id="rules" title="House rules" description={houseRules.current ? `Version ${houseRules.current.version}, published ${formatDateTime(houseRules.current.effectiveFrom)}. Saving publishes a new version.` : "Not published yet."}>
        <ActionForm action={houseRulesAction} submitLabel="Publish house rules" pendingLabel="Publishing…">
          <TextArea name="body" label="One rule per line" defaultValue={houseRules.current?.body ?? houseRules.latest?.body ?? ""} rows={7} required />
        </ActionForm>
      </Section>

      <Section
        id="cancellation"
        title="Cancellation policy"
        description={
          <span className="flex flex-wrap items-center gap-2">
            {cancellation.current ? <>Live: version {cancellation.current.version}.</> : <>No approved policy yet; new bookings carry no refund promise.</>}
            {cxl && cxl.status !== "APPROVED" ? <Badge variant="secondary">Draft v{cxl.version} · awaiting your approval</Badge> : null}
          </span>
        }
      >
        <div className="space-y-4">
          <ActionForm action={cancellationAction} submitLabel="Save draft">
            <TextArea name="body" label="Policy text guests will read" defaultValue={cxl?.body ?? ""} rows={4} required />
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Refund tiers</legend>
              <p className="text-xs text-muted-foreground">e.g. 15 days or more before arrival → 100%; 7 days → 50%; 0 days → 0%. Leave unused rows blank.</p>
              {tierRows.map((t, i) => (
                <div key={i} className="grid grid-cols-2 gap-3">
                  <Field name="daysBefore" label={i === 0 ? "At least this many days before arrival" : <span className="sr-only">Days before, tier {i + 1}</span>} type="number" min={0} max={365} defaultValue={t?.daysBefore ?? ""} />
                  <Field name="refundPercent" label={i === 0 ? "Refund %" : <span className="sr-only">Refund percent, tier {i + 1}</span>} type="number" min={0} max={100} defaultValue={t?.refundPercent ?? ""} />
                </div>
              ))}
            </fieldset>
            <Field name="nonRefundableDiscountPercent" label="Non-refundable rate discount % (optional)" type="number" min={0} max={50} defaultValue={nrDiscount ?? ""} className="max-w-xs" />
          </ActionForm>
          {cxl && cxl.status !== "APPROVED" ? (
            <ActionButton action={approveCancellationAction.bind(null, cxl.id)} label={`Approve draft v${cxl.version}`} pendingLabel="Approving…" confirm="Approve this cancellation policy? New bookings will carry it." />
          ) : null}
        </div>
      </Section>

      <Section id="gst" title="GST" description="Printed on invoices. We check the GSTIN's format and checksum; the CA confirms the tax treatment.">
        <ActionForm action={gstAction}>
          <Field name="legalName" label="Legal name (as on GST certificate)" defaultValue={e.name} required />
          <div className="grid gap-4 sm:grid-cols-3">
            <Select name="gstStatus" label="GST registration" defaultValue={e.gstStatus} options={[{ value: "unregistered", label: "Not registered" }, { value: "applied", label: "Applied" }, { value: "registered", label: "Registered" }]} />
            <Field name="gstin" label="GSTIN" defaultValue={e.gstin ?? ""} placeholder="27AAAAA0000A1Z5" className="sm:col-span-2" autoCapitalize="characters" />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field name="stateCode" label="State code" inputMode="numeric" defaultValue={e.stateCode} hint="Maharashtra is 27" required />
            <Field name="address" label="Registered address" defaultValue={e.address} className="sm:col-span-2" required />
          </div>
        </ActionForm>
      </Section>

      <Section id="bank" title="Bank and UPI for invoices" description="Printed on invoices and payment requests. The account number is never shown in full here or in the audit log.">
        <ActionForm action={bankAction}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field name="bankAccountName" label="Account holder" defaultValue={e.bankAccountName ?? ""} />
            <Field name="bankName" label="Bank" defaultValue={e.bankName ?? ""} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              name="bankAccountNumber" label={e.bankAccountNumber ? "New account number" : "Account number"} inputMode="numeric" autoComplete="off"
              placeholder={e.bankAccountNumber ? `Saved: ${maskAccount(e.bankAccountNumber)}` : ""} hint={e.bankAccountNumber ? "Leave blank to keep the saved account." : undefined}
            />
            <Field name="bankIfsc" label="IFSC" defaultValue={e.bankIfsc ?? ""} placeholder="HDFC0001234" autoCapitalize="characters" />
          </div>
          {e.bankAccountNumber ? <Checkbox name="keepAccount" value="1" label={`Keep saved account ${maskAccount(e.bankAccountNumber)}`} defaultChecked hint="Untick and leave the number blank to remove it." /> : null}
          <Field name="upiId" label="UPI ID" defaultValue={e.upiId ?? ""} placeholder="farmfete@okhdfcbank" className="max-w-sm" />
        </ActionForm>
      </Section>
    </div>
  );
}
