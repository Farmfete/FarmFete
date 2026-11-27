import { settingsForEdit } from "@/server/site/admin";
import { ActionForm, Checkbox, Field, Select, TextArea } from "@/components/forms/form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { settingsAction } from "../actions";

// access: settingsForEdit (content.manage)
export default async function SiteSettingsPage() {
  const { settings: s, promos } = await settingsForEdit.page();
  return (
    <ActionForm action={settingsAction} className="max-w-3xl space-y-6">
      <Card>
        <CardHeader><CardTitle className="text-base">Contact on the website</CardTitle><CardDescription>The WhatsApp button appears on every page once a number is set.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <Field name="tagline" label="Tagline (footer)" defaultValue={s?.tagline ?? ""} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field name="whatsapp" label="WhatsApp number" type="tel" defaultValue={s?.whatsappE164 ?? ""} placeholder="+91 98200 00000" />
            <Field name="instagramHandle" label="Instagram handle" defaultValue={s?.instagramHandle ?? ""} placeholder="farmfete" />
          </div>
          <TextArea name="whatsappMessage" label="WhatsApp message guests start with" defaultValue={s?.whatsappMessage ?? ""} rows={2} hint="The page they were on is added automatically." />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Location</CardTitle><CardDescription>Shown on the home page and the location page. Address and map pin are in Property settings.</CardDescription></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <Field name="nearestCity" label="Nearest city" defaultValue={s?.nearestCity ?? ""} placeholder="Mumbai" />
          <Field name="distanceKm" label="Distance (km)" type="number" min={1} defaultValue={s?.distanceKm ?? ""} />
          <Field name="driveTime" label="Drive time" defaultValue={s?.driveTime ?? ""} placeholder="about 2 hours" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Home page hero</CardTitle><CardDescription>Choose the hero photo in Photos. A video plays over it (muted, looping) if you add an MP4 link here.</CardDescription></CardHeader>
        <CardContent><Field name="heroVideoUrl" label="Hero video (MP4 link, optional)" defaultValue={s?.heroVideoUrl ?? ""} placeholder="https://…/farm.mp4" /></CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Analytics</CardTitle><CardDescription>Loaded only after a visitor allows analytics. Events sent: view_item (a home&apos;s page), begin_checkout (request dates), generate_lead (any enquiry), purchase (a booking confirmed).</CardDescription></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field name="ga4" label="Google Analytics 4 measurement ID" defaultValue={s?.ga4MeasurementId ?? ""} placeholder="G-XXXXXXXXXX" />
          <Field name="pixel" label="Meta Pixel ID" defaultValue={s?.metaPixelId ?? ""} placeholder="123456789012345" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Exit offer (optional)</CardTitle><CardDescription>On desktop, shown once to a visitor whose pointer leaves the window. Off by default.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <Checkbox name="exitOfferEnabled" label="Show the exit offer" defaultChecked={s?.exitOfferEnabled ?? false} />
          <Field name="exitOfferTitle" label="Title" defaultValue={s?.exitOfferTitle ?? ""} placeholder="Before you go: 10% off your first stay" />
          <TextArea name="exitOfferBody" label="Text" defaultValue={s?.exitOfferBody ?? ""} rows={2} />
          <Select name="exitOfferPromoCode" label="Promo code to show" defaultValue={s?.exitOfferPromoCode ?? ""} options={[{ value: "", label: "None" }, ...promos.map((c) => ({ value: c, label: c }))]} hint="Codes come from Pricing > Promo codes" />
        </CardContent>
      </Card>
    </ActionForm>
  );
}
