import { addOnList } from "@/server/property/addons";
import { PRICE_TYPE_LABEL } from "@/lib/pricing/addons";
import { formatINR, paiseToRupeeString } from "@/lib/format/money";
import { guardPage } from "@/lib/access/guard";
import { ActionForm, Checkbox, Field, Select } from "@/components/forms/form";
import { EmptyState, PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { saveAddOnAction } from "./actions";

type AddOn = Awaited<ReturnType<typeof addOnList.page>>[number];
const PRICE_TYPES = Object.entries(PRICE_TYPE_LABEL).map(([value, label]) => ({ value, label: label[0].toUpperCase() + label.slice(1) }));

function AddOnFields({ a }: { a?: AddOn }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field name="name" label="Name" defaultValue={a?.name ?? ""} placeholder="e.g. Bonfire evening" required className="sm:col-span-3" />
        <Select name="priceType" label="Priced" defaultValue={a?.priceType ?? "PER_BOOKING"} options={PRICE_TYPES} />
        <Field name="price" label="Price (₹, before GST)" inputMode="decimal" defaultValue={a ? paiseToRupeeString(a.pricePaise) : ""} placeholder="1500" required />
      </div>
      <Field name="description" label="Description (optional)" defaultValue={a?.description ?? ""} />
      <Select name="mealType" label="Is it a meal?" defaultValue={a?.mealType ?? ""} hint="A meal add-on (e.g. barbecue) is planned on the kitchen's meal calendar for the arrival evening." options={[{ value: "", label: "No" }, { value: "BBQ", label: "Yes: BBQ" }, { value: "DINNER", label: "Yes: dinner" }, { value: "LUNCH", label: "Yes: lunch" }, { value: "SNACKS", label: "Yes: hi-tea" }, { value: "BREAKFAST", label: "Yes: breakfast" }]} />
      <div className="grid gap-2 sm:grid-cols-2">
        <Checkbox name="needsKitchen" label="Needs the kitchen" defaultChecked={a?.needsKitchen ?? false} hint="Shows on the kitchen's meal board." />
        <Checkbox name="needsCaretaker" label="Needs caretaker prep" defaultChecked={a?.needsCaretaker ?? false} hint="Shows on the caretaker's day list." />
        <Checkbox name="isActive" label="Active" defaultChecked={a?.isActive ?? true} />
        <Checkbox name="sellOnline" label="Guests can add it online" defaultChecked={a?.sellOnline ?? true} />
      </div>
    </>
  );
}

// access: addOnList (pricing.read); editing is property.manage (Owner)
export default async function AddOns() {
  await guardPage({ perm: "property.manage" }, async () => null);
  const addOns = await addOnList.page();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Add-ons" subtitle="Extras guests can add to a stay. Prices are before GST." />
      <Card>
        <CardHeader><CardTitle className="text-base">New add-on</CardTitle></CardHeader>
        <CardContent><ActionForm action={saveAddOnAction.bind(null, null)} submitLabel="Create add-on" resetOnSuccess><AddOnFields /></ActionForm></CardContent>
      </Card>
      {addOns.length === 0 ? <EmptyState>No add-ons yet.</EmptyState> : (
        <ul className="space-y-3">
          {addOns.map((a) => (
            <li key={a.id}>
              <details className="group rounded-lg border bg-card">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 p-4">
                  <span className="font-medium">{a.name}</span>
                  <span className="flex flex-wrap items-center gap-1.5 text-sm">
                    {formatINR(a.pricePaise)} <span className="text-muted-foreground">{PRICE_TYPE_LABEL[a.priceType].toLowerCase()}</span>
                    {a.needsKitchen ? <Badge variant="outline">Kitchen</Badge> : null}
                    {a.needsCaretaker ? <Badge variant="outline">Caretaker</Badge> : null}
                    {!a.isActive ? <Badge variant="secondary">Inactive</Badge> : !a.sellOnline ? <Badge variant="secondary">Staff only</Badge> : null}
                  </span>
                </summary>
                <div className="border-t p-4"><ActionForm action={saveAddOnAction.bind(null, a.id)}><AddOnFields a={a} /></ActionForm></div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
