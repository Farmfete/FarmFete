import Link from "next/link";
import { pageForEdit } from "@/server/site/admin";
import { ActionForm, Field, TextArea } from "@/components/forms/form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { pageAction } from "../../actions";

// access: pageForEdit (content.manage)
export default async function EditPage({ params }: PageProps<"/admin/content/pages/[slug]">) {
  const { slug } = await params;
  const p = await pageForEdit.page(slug);
  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle className="text-base">{p.def.name}</CardTitle>
        <CardDescription>Shown at <Link href={p.def.path} target="_blank" className="underline">{p.def.path}</Link>. Leave a field blank to hide it where the page allows.</CardDescription>
      </CardHeader>
      <CardContent>
        <ActionForm action={pageAction.bind(null, slug)} submitLabel="Save and publish">
          {p.def.fields.map((f) =>
            f.kind === "line"
              ? <Field key={f.key} name={f.key} label={f.label} defaultValue={p.text[f.key]} hint={f.hint} maxLength={160} />
              : <TextArea key={f.key} name={f.key} label={f.label} defaultValue={p.text[f.key]} hint={f.hint} rows={3} />,
          )}
          <fieldset className="space-y-4 rounded-md border p-4">
            <legend className="px-1 text-sm font-medium">Search engines and link previews</legend>
            <Field name="seoTitle" label="SEO title" defaultValue={p.seoTitle} maxLength={70} hint="10–70 characters. Shown as the blue link in Google." />
            <TextArea name="seoDesc" label="SEO description" defaultValue={p.seoDesc} maxLength={170} rows={2} hint="50–170 characters. The grey text under the link." />
          </fieldset>
        </ActionForm>
      </CardContent>
    </Card>
  );
}
