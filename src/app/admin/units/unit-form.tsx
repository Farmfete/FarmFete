import { ActionForm, Checkbox, Field, Select, TextArea } from "@/components/forms/form";
import { UNIT_KINDS, UNIT_KIND_LABEL, type unitForEdit } from "@/server/property/units";
import { roomsOf } from "@/lib/content/units";
import { saveUnitAction } from "./actions";
import { RoomsEditor } from "./rooms-editor";

type Data = Awaited<ReturnType<typeof unitForEdit.page>>;

export function UnitForm({ data }: { data: Data }) {
  const u = data.unit;
  const selected = new Set(u?.unitAmenities.map((a) => a.amenityId) ?? []);
  const byCategory = Map.groupBy(data.amenities, (a) => a.category ?? "Other");
  return (
    <ActionForm action={saveUnitAction.bind(null, u?.id ?? null)} submitLabel={u ? "Save unit" : "Create unit"} pendingLabel={u ? "Saving…" : "Creating…"}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="name" label="Name" defaultValue={u?.name ?? ""} required />
        <Select name="kind" label="Type" defaultValue={u?.kind ?? "COTTAGE"} options={UNIT_KINDS.map((k) => ({ value: k, label: UNIT_KIND_LABEL[k] }))} hint="A whole-property unit blocks all units inside it, and vice versa." />
      </div>
      <Select
        name="parentUnitId" label="Part of" defaultValue={u?.parentUnitId ?? ""}
        options={[{ value: "", label: "Nothing (stands alone)" }, ...data.parents.map((p) => ({ value: p.id, label: p.name }))]}
        hint={u?.children.length ? `Contains: ${u.children.map((c) => c.name).join(", ")}` : "Choose the whole-property unit this cottage, room or lawn belongs to."}
      />
      <div className="grid gap-4 sm:grid-cols-4">
        <Field name="maxOccupancy" label="Max guests" type="number" min={1} defaultValue={u?.maxOccupancy ?? 2} required />
        <Field name="baseOccupancy" label="Base occupancy" type="number" min={1} defaultValue={u?.baseOccupancy ?? 2} hint="Included in the price" required />
        <Field name="bedrooms" label="Bedrooms" type="number" min={0} defaultValue={u?.bedrooms ?? 1} required />
        <Field name="bedCount" label="Beds" type="number" min={0} defaultValue={u?.bedCount ?? 1} required />
      </div>
      <Field name="bedConfig" label="Bed setup" defaultValue={u?.bedConfig ?? ""} placeholder="e.g. 2 King, 1 sofa-bed" />
      <Field name="shortDesc" label="One-line description" defaultValue={u?.shortDesc ?? ""} maxLength={200} />
      <TextArea name="description" label="Full description" defaultValue={u?.description ?? ""} rows={4} />
      <fieldset className="space-y-4 rounded-md border p-4">
        <legend className="px-1 text-sm font-medium">On the website</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field name="bhkLabel" label="Size label" defaultValue={u?.bhkLabel ?? ""} placeholder="3BHK villa" maxLength={40} hint="Shown beside the name. Leave blank to show bedrooms and guests." />
          <Field name="priceLabel" label="Price line" defaultValue={u?.priceLabel ?? ""} placeholder="From ₹18,000 a night" maxLength={80} hint="Leave blank to show the lowest rate from Pricing automatically." />
        </div>
        <Field name="headline" label="Headline on its page" defaultValue={u?.headline ?? ""} maxLength={160} placeholder="Three bedrooms around a courtyard, with its own pool" />
        <RoomsEditor initial={roomsOf(u?.rooms)} />
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Amenities</legend>
        {data.amenities.length === 0 ? <p className="text-sm text-muted-foreground">No amenities yet; add some below.</p> : null}
        {[...byCategory].map(([cat, items]) => (
          <div key={cat} className="space-y-1">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{cat}</p>
            <div className="grid gap-1 sm:grid-cols-3">
              {items.map((a) => <Checkbox key={a.id} name="amenityIds" value={a.id} label={a.name} defaultChecked={selected.has(a.id)} />)}
            </div>
          </div>
        ))}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Availability</legend>
        <Checkbox name="isActive" label="Active" defaultChecked={u?.isActive ?? true} hint="Inactive units can't be held or booked and are hidden from guests." />
        <Checkbox name="sellOnline" label="Bookable online" defaultChecked={u?.sellOnline ?? true} />
        <Checkbox name="instantBook" label="Instant booking (no approval)" defaultChecked={u?.instantBook ?? true} />
      </fieldset>
    </ActionForm>
  );
}
