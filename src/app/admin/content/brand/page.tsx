import Link from "next/link";
import { brandForEdit, photoLibrary, type BrandSlot } from "@/server/site/cms";
import { ActionButton, ActionForm, Field } from "@/components/forms/form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PhotoPicker } from "@/components/admin/photo-picker";
import { brandImageAction, clearBrandImageAction, heroOverlayAction } from "../cms-actions";

const SLOTS: { slot: BrandSlot; title: string; help: string; accept: string; dark?: boolean }[] = [
  { slot: "logo", title: "Logo", help: "Your official logo, for light backgrounds (emails, invoices, light sections). SVG is best; PNG with a transparent background also works.", accept: "image/svg+xml,image/png,image/webp" },
  { slot: "logoDark", title: "Logo for dark backgrounds", help: "Usually the white version. Shown in the website header over the cover photo and in the footer. Without it, the logo above is used.", accept: "image/svg+xml,image/png,image/webp", dark: true },
  { slot: "symbol", title: "Symbol", help: "The mark on its own, square, at least 256 × 256. Used as the browser tab and phone home-screen icon.", accept: "image/svg+xml,image/png,image/webp" },
  { slot: "hero", title: "Cover photo", help: "The big photo at the top of the home page. A wide landscape photo, at least 2000 pixels across, looks best.", accept: "image/jpeg,image/png,image/webp" },
];

// access: brandForEdit, photoLibrary (content.manage)
export default async function BrandPage() {
  const b = await brandForEdit.page();
  const library = await photoLibrary.page();
  return (
    <div className="max-w-4xl space-y-6">
      <p className="text-sm text-muted-foreground">
        Logo, symbol and cover photo. The cover headline and the text under it are in{" "}
        <Link href="/admin/content/pages/home" className="underline">Overview → Home</Link>; button colours and fonts in{" "}
        <Link href="/admin/content/theme" className="underline">Theme</Link>.
      </p>
      {SLOTS.map((s) => {
        const cur = b[s.slot];
        return (
          <Card key={s.slot}>
            <CardHeader><CardTitle className="text-base">{s.title}</CardTitle><CardDescription>{s.help}</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              <div className={`grid min-h-24 place-items-center rounded-md border p-4 ${s.dark ? "bg-neutral-900" : "bg-muted/40"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- admin preview of an upload */}
                {cur ? <img src={cur.url} alt={`Current ${s.title.toLowerCase()}`} className={s.slot === "hero" ? "max-h-56 w-full rounded object-cover" : s.slot === "symbol" ? "size-20 object-contain" : "max-h-20 max-w-full object-contain"} /> : <span className={`text-sm ${s.dark ? "text-neutral-400" : "text-muted-foreground"}`}>None yet{s.slot === "logo" || s.slot === "logoDark" ? " — the property name is shown in the heading font" : ""}</span>}
              </div>
              <ActionForm action={brandImageAction.bind(null, s.slot)} encType="multipart/form-data" submitLabel={cur ? "Replace" : "Save"} resetOnSuccess>
                <Field name="file" label="Upload a file" type="file" accept={s.accept} />
                {s.slot === "hero" ? <PhotoPicker name="pick" library={library} single upload={false} label="or choose a photo already uploaded" /> : null}
              </ActionForm>
              {cur ? <ActionButton action={clearBrandImageAction.bind(null, s.slot)} label="Remove" danger confirm={`Remove the ${s.title.toLowerCase()}?`} /> : null}
            </CardContent>
          </Card>
        );
      })}
      <Card>
        <CardHeader><CardTitle className="text-base">Cover photo darkening</CardTitle><CardDescription>Darkens the cover photo so the headline stays readable. 0 is none, 80 is very dark; 30–45 suits most photos.</CardDescription></CardHeader>
        <CardContent>
          <ActionForm action={heroOverlayAction}>
            <Field name="heroOverlay" label="Darkening (0–80)" type="number" min={0} max={80} step={5} defaultValue={b.heroOverlay} className="max-w-40" />
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
