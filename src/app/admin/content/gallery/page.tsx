import { galleryList } from "@/server/site/admin";
import { ActionButton, ActionForm, Field, Select } from "@/components/forms/form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { heroAction, movePhotoAction, photoAction, removePhotoAction, uploadGalleryAction } from "../actions";
import { Reorder } from "../reorder";

// access: galleryList (content.manage)
export default async function GalleryAdmin() {
  const g = await galleryList.page();
  const areaOpts = [{ value: "", label: "No place" }, ...g.areas.map((a) => ({ value: a, label: a }))];
  const seasonOpts = [{ value: "", label: "Any season" }, ...g.seasons.map((s) => ({ value: s, label: s }))];
  return (
    <div className="max-w-5xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Upload photos</CardTitle>
          <CardDescription>
            For the gallery, the home page hero and content items. Photos of a home are added on that home&apos;s page in Units and appear in the gallery too.
            {g.storage === "local" ? " (Stored on this computer while Supabase Storage isn't configured.)" : ""}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={uploadGalleryAction} submitLabel="Upload" pendingLabel="Uploading…" resetOnSuccess encType="multipart/form-data">
            <Field name="photos" label="Photos (up to 6)" type="file" accept="image/jpeg,image/png,image/webp" multiple required />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field name="alt" label="What's in the photo" hint="Read aloud to people using screen readers, e.g. “Pool at sunset with loungers”" required />
              <Field name="caption" label="Caption (optional)" />
              <Select name="area" label="Place" options={areaOpts} />
              <Select name="season" label="Season" options={seasonOpts} />
            </div>
          </ActionForm>
        </CardContent>
      </Card>
      <ul className="grid gap-4 sm:grid-cols-2">
        {g.photos.map((p, i) => (
          <li key={p.id} className="rounded-lg border bg-card p-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- admin preview of an upload */}
            <img src={p.url} alt={p.alt ?? ""} className="aspect-[4/3] w-full rounded object-cover" />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {g.heroMediaId === p.id ? <Badge>Home page hero</Badge> : <ActionButton action={heroAction.bind(null, p.id)} label="Use as hero" />}
              {p.width && p.height ? <span className="text-xs text-muted-foreground">{p.width}×{p.height}</span> : null}
              <span className="flex-1" />
              <Reorder label={p.alt ?? "photo"} first={i === 0} last={i === g.photos.length - 1} up={movePhotoAction.bind(null, p.id, "up")} down={movePhotoAction.bind(null, p.id, "down")} />
            </div>
            <details className="mt-2">
              <summary className="cursor-pointer text-sm">Edit details</summary>
              <div className="mt-2 space-y-2">
                <ActionForm action={photoAction.bind(null, p.id)} className="space-y-3">
                  <Field name="alt" label="What's in the photo" defaultValue={p.alt ?? ""} required />
                  <Field name="caption" label="Caption" defaultValue={p.caption ?? ""} />
                  <div className="grid grid-cols-2 gap-3">
                    <Select name="area" label="Place" defaultValue={p.area ?? ""} options={areaOpts} />
                    <Select name="season" label="Season" defaultValue={p.season ?? ""} options={seasonOpts} />
                  </div>
                </ActionForm>
                <ActionButton action={removePhotoAction.bind(null, p.id)} label="Remove photo" danger confirm="Remove this photo from the website?" />
              </div>
            </details>
          </li>
        ))}
      </ul>
      {g.photos.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">No gallery photos yet. Until you add some, the website shows illustrations.</p> : null}
      {g.heroMediaId ? <ActionButton action={heroAction.bind(null, null)} label="Stop using a hero photo" /> : null}
    </div>
  );
}
