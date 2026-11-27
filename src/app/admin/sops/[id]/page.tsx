import Link from "next/link";
import { sopForEdit, sopAdminList } from "@/server/staff/sops";
import { SOP_ACTIONS } from "@/lib/sop/actions";
import { saveSopAction } from "@/app/actions/staff";
import { ActionForm, Checkbox, Field, TextArea } from "@/components/forms/form";
import { PageHeader } from "@/components/shell/page-header";

const ROLES = [["HOUSEKEEPING", "Caretaker"], ["KITCHEN", "Kitchen"], ["MANAGER", "Manager"]] as const;

// access: sopForEdit / sopAdminList (property.manage); saves through saveSop (property.manage)
export default async function EditSop({ params }: PageProps<"/admin/sops/[id]">) {
  const { id } = await params;
  const isNew = id === "new";
  const s = isNew ? null : await sopForEdit.page(id);
  if (isNew) await sopAdminList.page();
  const calls = (s?.callWho ?? []).map((c) => [c.label, c.labelHi ?? "", c.role ?? c.phone ?? ""].join(" | ")).join("\n");
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/admin/sops" className="text-sm underline">All SOPs</Link>
      <PageHeader title={s ? s.titleEn : "New SOP"} subtitle="One step per line. Keep steps short: staff read them on a phone, often in a hurry." />
      <ActionForm action={saveSopAction.bind(null, s?.id ?? null)} submitLabel="Save SOP">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field name="titleEn" label="Title (English)" defaultValue={s?.titleEn} required />
          <Field name="titleHi" label="Title (Hindi)" defaultValue={s?.titleHi} required />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextArea name="stepsEn" label="Steps (English)" defaultValue={s?.stepsEn} required rows={10} />
          <TextArea name="stepsHi" label="Steps (Hindi)" defaultValue={s?.stepsHi} required rows={10} />
        </div>
        <TextArea name="calls" label="Who to call" defaultValue={calls} rows={4} hint="One per line: English label | Hindi label | MANAGER, OWNER_ADMIN, GUEST (their number is filled in) or a fixed number such as 108." />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Buttons to record it in the app</legend>
          <div className="grid gap-1 sm:grid-cols-2">
            {Object.entries(SOP_ACTIONS).map(([k, a]) => <Checkbox key={k} name="actions" value={k} label={a.en} defaultChecked={s?.actions.includes(k) ?? false} />)}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Shown to (none ticked = everyone)</legend>
          <div className="flex flex-wrap gap-4">{ROLES.map(([v, l]) => <Checkbox key={v} name="roles" value={v} label={l} defaultChecked={s?.roles.includes(v) ?? false} />)}</div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field name="key" label="Short id" defaultValue={s?.key} required hint="Used for links from screens, e.g. power-water" />
          <Field name="sortOrder" label="Order" inputMode="numeric" defaultValue={String(s?.sortOrder ?? 500)} />
          <div className="pt-6"><Checkbox name="isActive" label="Shown to staff" defaultChecked={s?.isActive ?? true} /></div>
        </div>
      </ActionForm>
    </div>
  );
}
