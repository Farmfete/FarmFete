import { faqList } from "@/server/site/admin";
import { ActionButton, ActionForm, Checkbox, Field, TextArea } from "@/components/forms/form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { deleteFaqAction, faqAction, moveFaqAction } from "../actions";
import { Reorder } from "../reorder";

type Faq = Awaited<ReturnType<typeof faqList.page>>[number];
function FaqFields({ f }: { f?: Faq }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
        <Field name="question" label="Question" defaultValue={f?.question ?? ""} required />
        <Field name="category" label="Topic" defaultValue={f?.category ?? "General"} hint="Groups questions on /faqs" />
      </div>
      <TextArea name="answer" label="Answer" defaultValue={f?.answer ?? ""} rows={3} required />
      <div className="flex flex-wrap gap-6">
        <Checkbox name="isFeatured" label="Show on the home page" defaultChecked={f?.isFeatured ?? false} />
        <Checkbox name="isPublished" label="Show on the website" defaultChecked={f?.isPublished ?? true} />
      </div>
    </>
  );
}

// access: faqList (content.manage)
export default async function FaqAdmin() {
  const faqs = await faqList.page();
  return (
    <div className="max-w-4xl space-y-6">
      <ul className="space-y-3">
        {faqs.map((f, i) => (
          <li key={f.id}>
            <details className="rounded-lg border bg-card">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 p-3">
                <span className="flex-1 font-medium">{f.question}</span>
                <Badge variant="outline">{f.category}</Badge>
                {f.isFeatured ? <Badge>Home page</Badge> : null}
                {!f.isPublished ? <Badge variant="secondary">Hidden</Badge> : null}
                <Reorder label={f.question} first={i === 0} last={i === faqs.length - 1} up={moveFaqAction.bind(null, f.id, "up")} down={moveFaqAction.bind(null, f.id, "down")} />
              </summary>
              <div className="space-y-3 border-t p-4">
                <ActionForm action={faqAction.bind(null, f.id)}><FaqFields f={f} /></ActionForm>
                <ActionButton action={deleteFaqAction.bind(null, f.id)} label="Delete" danger confirm="Delete this question?" />
              </div>
            </details>
          </li>
        ))}
      </ul>
      <Card><CardHeader><CardTitle className="text-base">Add a question</CardTitle></CardHeader><CardContent><ActionForm action={faqAction.bind(null, null)} submitLabel="Add" resetOnSuccess><FaqFields /></ActionForm></CardContent></Card>
    </div>
  );
}
