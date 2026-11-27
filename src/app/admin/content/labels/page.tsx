import { labelsForEdit } from "@/server/site/cms";
import { ActionForm, Field } from "@/components/forms/form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { labelsAction } from "../cms-actions";

// access: labelsForEdit (content.manage)
export default async function LabelsPage() {
  const { defs, values, changed } = await labelsForEdit.page();
  const groups = [...new Set(defs.map((d) => d.group))];
  const changedSet = new Set(changed);
  return (
    <ActionForm action={labelsAction} submitLabel="Save text" className="max-w-3xl space-y-6">
      <p className="text-sm text-muted-foreground">
        The words on the website&apos;s menu, buttons and short messages. Clear a box to go back to the original.
        Words in curly brackets, like {"{name}"}, are filled in automatically; keep them as they are.
        Button colours are in Theme.
      </p>
      {groups.map((g) => (
        <Card key={g}>
          <CardHeader><CardTitle className="text-base">{g}</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {defs.filter((d) => d.group === g).map((d) => (
              <Field key={d.key} name={d.key} label={<>{d.label}{changedSet.has(d.key) ? <span className="ml-2 text-xs font-normal text-primary">changed</span> : null}</>}
                defaultValue={values[d.key]} placeholder={d.default} maxLength={120}
                hint={d.vars?.length ? `Original: “${d.default}”. Can use ${d.vars.map((v) => `{${v}}`).join(", ")}` : `Original: “${d.default}”`} />
            ))}
          </CardContent>
        </Card>
      ))}
    </ActionForm>
  );
}
