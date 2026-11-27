import { guestInfo } from "@/server/notify/admin";
import { PageHeader } from "@/components/shell/page-header";
import { ActionButton, ActionForm, Checkbox, Field, TextArea } from "@/components/forms/form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NotifyTabs } from "@/components/notify/tabs";
import { guestInfoAction, syncWhatsAppAction } from "../actions";

export default async function NotifySettings() {
  const g = await guestInfo.page();
  const env = process.env;
  const status = [
    ["Email (Resend)", !!env.RESEND_API_KEY, "RESEND_API_KEY, EMAIL_FROM"],
    ["WhatsApp (Meta Cloud API)", !!(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID), "WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_WABA_ID"],
    ["SMS fallback (Twilio)", !!(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN), "TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_MESSAGING_SERVICE_SID"],
    ["Staff app push", !!(env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY), "NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY"],
  ] as const;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Messages" />
      <NotifyTabs current="/admin/notifications/settings" />
      <div className="space-y-6">
        <Card>
          <CardHeader><CardTitle>Channels</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <ul className="divide-y rounded-md border">
              {status.map(([name, ok, vars]) => (
                <li key={name} className="flex flex-wrap items-center justify-between gap-2 p-2.5"><span>{name}</span><span className={ok ? "text-primary" : "text-muted-foreground"}>{ok ? "connected" : `not set up (${vars})`}</span></li>
              ))}
            </ul>
            <p className="text-muted-foreground">WhatsApp sends only on templates Meta has approved. After Meta approves them, sync here.</p>
            <ActionButton action={syncWhatsAppAction} label="Sync WhatsApp approvals" pendingLabel="Syncing…" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>What guests are told</CardTitle></CardHeader>
          <CardContent>
            <ActionForm action={guestInfoAction}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field name="caretakerName" label="Caretaker's name" defaultValue={g?.caretakerName ?? ""} hint="Day before arrival + welcome message" />
                <Field name="caretakerPhone" label="Caretaker's number" type="tel" defaultValue={g?.caretakerPhone ?? ""} />
                <Field name="wifiName" label="Wi-Fi network" defaultValue={g?.wifiName ?? ""} hint="Sent on check-in day only" />
                <Field name="wifiPassword" label="Wi-Fi password" defaultValue={g?.wifiPassword ?? ""} />
                <TextArea name="emergencyContacts" label="Emergency contacts" rows={3} defaultValue={g?.emergencyContacts ?? ""} hint="One per line, e.g. Ambulance: 108" className="sm:col-span-2" />
                <TextArea name="whatToCarry" label="What to carry" rows={3} defaultValue={g?.whatToCarry ?? ""} className="sm:col-span-2" />
                <TextArea name="directions" label="Directions" rows={3} defaultValue={g?.directions ?? ""} hint="With the Google Maps pin from Property" className="sm:col-span-2" />
                <Field name="brochureUrl" label="Brochure link" type="url" defaultValue={g?.brochureUrl ?? ""} hint="Enquiry reply; the homes page if empty" />
                <Field name="rebookPromoCode" label="Returning-guest promo code" defaultValue={g?.rebookPromoCode ?? ""} hint="Thank-you and marketing messages" />
                <Field name="emailFrom" label="Send emails from" defaultValue={g?.emailFrom ?? ""} placeholder="FarmFete <stay@farmfete.in>" hint="Domain must be verified in Resend" className="sm:col-span-2" />
              </div>
              <h3 className="pt-2 text-sm font-semibold">Staff alerts</h3>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field name="alertEscalationMinutes" label="Escalate if not acknowledged (minutes)" type="number" min={5} max={1440} defaultValue={g?.alertEscalationMinutes ?? 60} required />
                <Field name="digestHour" label="Daily digest at (hour)" type="number" min={0} max={23} defaultValue={g?.digestHour ?? 8} required />
                <Field name="staffAlertsWhatsappE164" label="Shared staff WhatsApp (optional)" type="tel" defaultValue={g?.staffAlertsWhatsappE164 ?? ""} hint="Gets a copy of every alert" />
              </div>
              <Checkbox name="marketingEnabled" label="Send marketing messages (birthday, anniversary, win-back)" hint="Each also has its own switch; guests who opt out are skipped." defaultChecked={g?.marketingEnabled ?? false} />
            </ActionForm>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
