import { notFound } from "next/navigation";
import { itemList, COLLECTION_LABEL, COLLECTIONS, type Collection } from "@/server/site/admin";
import { ActionButton, ActionForm, Checkbox, Field, Select, TextArea } from "@/components/forms/form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { deleteItemAction, itemAction, moveItemAction, removeItemImageAction } from "../../actions";
import { Reorder } from "../../reorder";
import { PhotoPicker, type LibraryPhoto } from "@/components/admin/photo-picker";
import { photoLibrary } from "@/server/site/cms";

const HELP: Record<Collection, string> = {
  HIGHLIGHT: "Short reasons to come, shown in a row on the home page. Keep each to a line or two.",
  EXPERIENCE: "Meals, bonfire, barbecue, decor… Link one to an add-on and its price appears automatically.",
  EVENT_TYPE: "The kinds of events you host, shown on the Events page and offered in its enquiry form.",
  INSTAGRAM: "Pick photos for the Instagram strip on the home page. Link each to its post, or leave blank to link to your profile.",
};

type Item = Awaited<ReturnType<typeof itemList.page>>["items"][number];

function ItemFields({ c, item, addOns, library }: { c: Collection; item?: Item; addOns: { id: string; name: string }[]; library: LibraryPhoto[] }) {
  const detail = c === "EXPERIENCE" || c === "EVENT_TYPE";
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field name="title" label={c === "INSTAGRAM" ? "Description (for screen readers)" : "Title"} defaultValue={item?.title ?? ""} required />
        {c === "EXPERIENCE" ? <Select name="addOnId" label="Price from add-on" defaultValue={item?.addOnId ?? ""} options={[{ value: "", label: "No price shown" }, ...addOns.map((a) => ({ value: a.id, label: a.name }))]} /> : null}
        {c !== "HIGHLIGHT" ? <Field name="linkUrl" label="Link (optional)" defaultValue={item?.linkUrl ?? ""} placeholder={c === "INSTAGRAM" ? "https://instagram.com/p/…" : "/events"} /> : null}
      </div>
      {c !== "INSTAGRAM" ? <TextArea name="body" label="Text" defaultValue={item?.body ?? ""} rows={2} /> : null}
      {detail ? (
        <details className="rounded-md border p-3">
          <summary className="cursor-pointer text-sm font-medium">Its own page: address, longer text and photos</summary>
          <div className="mt-3 space-y-3">
            <Field name="slug" label="Page address" defaultValue={item?.slug ?? ""} placeholder="made from the title" hint={`farmfete.in/${c === "EXPERIENCE" ? "experiences" : "events"}/${item?.slug ?? "…"}`} />
            <TextArea name="longBody" label="Full description" defaultValue={item?.longBody ?? ""} rows={6} hint="Shown on its own page. Leave a blank line between paragraphs." />
            <input type="hidden" name="galleryPicker" value="1" />
            <PhotoPicker name="gallery" library={library} value={item?.galleryIds ?? []} label="Photos on its page" />
          </div>
        </details>
      ) : null}
      {c !== "HIGHLIGHT" ? <Field name="image" label={item?.imageUrl ? "Replace card photo" : "Card photo"} type="file" accept="image/jpeg,image/png,image/webp" hint="JPG, PNG or WebP, up to 8 MB" /> : null}
      <Checkbox name="isPublished" label="Show on the website" defaultChecked={item?.isPublished ?? true} />
    </>
  );
}

// access: itemList (content.manage)
export default async function Items({ params }: PageProps<"/admin/content/items/[collection]">) {
  const { collection } = await params;
  if (!COLLECTIONS.includes(collection as Collection)) notFound();
  const c = collection as Collection;
  const { items, addOns } = await itemList.page(c);
  const library = c === "EXPERIENCE" || c === "EVENT_TYPE" ? await photoLibrary.page() : [];
  return (
    <div className="max-w-4xl space-y-6">
      <p className="text-sm text-muted-foreground">{HELP[c]}</p>
      <ul className="space-y-3">
        {items.map((it, i) => (
          <li key={it.id}>
            <details className="rounded-lg border bg-card">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 p-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnail of an upload */}
                {it.imageUrl ? <img src={it.imageUrl} alt="" className="size-12 rounded object-cover" /> : c !== "HIGHLIGHT" ? <span className="grid size-12 place-items-center rounded bg-muted text-[10px] text-muted-foreground">No photo</span> : null}
                <span className="flex-1 font-medium">{it.title}</span>
                {!it.isPublished ? <Badge variant="secondary">Hidden</Badge> : null}
                {it.addOn ? <Badge variant="outline">Priced: {it.addOn.name}</Badge> : null}
                <Reorder label={it.title} first={i === 0} last={i === items.length - 1} up={moveItemAction.bind(null, it.id, "up")} down={moveItemAction.bind(null, it.id, "down")} />
              </summary>
              <div className="space-y-3 border-t p-4">
                <ActionForm action={itemAction.bind(null, c, it.id)} encType="multipart/form-data"><ItemFields c={c} item={it} addOns={addOns} library={library} /></ActionForm>
                <div className="flex flex-wrap gap-2">
                  {it.imageUrl ? <ActionButton action={removeItemImageAction.bind(null, it.id)} label="Remove photo" /> : null}
                  <ActionButton action={deleteItemAction.bind(null, it.id)} label="Delete" danger confirm={`Delete “${it.title}”?`} />
                </div>
              </div>
            </details>
          </li>
        ))}
        {items.length === 0 ? <li className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Nothing here yet. Add the first one below.</li> : null}
      </ul>
      <Card>
        <CardHeader><CardTitle className="text-base">Add to {COLLECTION_LABEL[c].toLowerCase()}</CardTitle><CardDescription>New items go to the end; move them with the arrows.</CardDescription></CardHeader>
        <CardContent><ActionForm action={itemAction.bind(null, c, null)} submitLabel="Add" resetOnSuccess encType="multipart/form-data"><ItemFields c={c} addOns={addOns} library={library} /></ActionForm></CardContent>
      </Card>
    </div>
  );
}
