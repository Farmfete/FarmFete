"use client";

import { useEffect, useRef, useState } from "react";
import { ActionForm, Field } from "@/components/forms/form";
import { Badge } from "@/components/ui/badge";
import type { FormState } from "@/components/forms/form";
import type { Channel } from "@/lib/notify/templates";

type Preview = { subject: string; text: string; html: string | null; missing: string[]; unknown?: string[]; source: string };

/**
 * Edit a template with live preview (real booking data when there is one). Variables are
 * inserted at the cursor. Saving makes a new version; Test send uses the text as typed.
 */
export function TemplateEditor(props: {
  channel: Channel;
  initial: { subject: string | null; body: string; providerTemplateName: string | null; providerParams: string[]; providerLanguage: string };
  variables: { name: string; help: string }[];
  initialPreview: Preview;
  save: (p: FormState, f: FormData) => Promise<FormState>;
  test: (p: FormState, f: FormData) => Promise<FormState>;
  preview: (draft: { subject?: string; body: string }) => Promise<({ ok: true } & Preview) | { ok: false; error: string }>;
}) {
  const [subject, setSubject] = useState(props.initial.subject ?? "");
  const [body, setBody] = useState(props.initial.body);
  const [preview, setPreview] = useState<Preview>(props.initialPreview);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  const isEmail = props.channel === "EMAIL";

  useEffect(() => {
    const t = setTimeout(() => {
      props.preview({ subject: isEmail || props.channel === "IN_APP" ? subject : undefined, body }).then((r) => {
        if (r.ok) { setPreview(r); setErr(null); } else setErr(r.error);
      });
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject, body]);

  function insert(name: string) {
    const el = ref.current;
    const token = `{{${name}}}`;
    if (!el) { setBody((b) => b + token); return; }
    const [a, z] = [el.selectionStart, el.selectionEnd];
    setBody(body.slice(0, a) + token + body.slice(z));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + token.length, a + token.length); });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-4">
        <ActionForm action={props.save} submitLabel="Save new version" pendingLabel="Saving…">
          {isEmail || props.channel === "IN_APP" ? (
            <Field name="subject" label={isEmail ? "Subject" : "Title"} value={subject} onChange={(e) => setSubject(e.target.value)} />
          ) : null}
          <div className="space-y-1.5">
            <label htmlFor="tpl-body" className="text-sm font-medium">Message</label>
            <textarea id="tpl-body" ref={ref} name="body" rows={14} value={body} onChange={(e) => setBody(e.target.value)} className="w-full rounded-md border bg-transparent px-3 py-2 font-mono text-sm" />
            <p className="text-xs text-muted-foreground">
              {"{{name}}"} inserts a value. {"{{#due}}…{{/due}}"} shows text only when there is a value; {"{{^due}}…{{/due}}"} only when there isn&apos;t.
              {isEmail ? " Blank line = new paragraph, “- ” = bullet, **bold**, [text](link)." : ""}
            </p>
          </div>
          {props.channel === "WHATSAPP" ? (
            <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
              <Field name="providerTemplateName" label="Meta template name" defaultValue={props.initial.providerTemplateName ?? ""} hint="Exactly as submitted in Meta Business Manager" />
              <Field name="providerLanguage" label="Language code" defaultValue={props.initial.providerLanguage} hint="en, hi, en_US…" />
              <Field name="providerParams" label="Parameters, in order ({{1}}, {{2}}…)" defaultValue={props.initial.providerParams.join(", ")} className="sm:col-span-2" hint="Variable names separated by commas. The message above is what Meta's template should say; WhatsApp sends Meta's approved text with these values." />
            </div>
          ) : null}
        </ActionForm>
        <div>
          <p className="mb-1.5 text-sm font-medium">Variables</p>
          <div className="flex flex-wrap gap-1.5">
            {props.variables.map((v) => (
              <button key={v.name} type="button" title={v.help} onClick={() => insert(v.name)} className="rounded border bg-muted/50 px-1.5 py-0.5 font-mono text-xs hover:border-primary">{`{{${v.name}}}`}</button>
            ))}
          </div>
        </div>
        {props.channel !== "IN_APP" ? (
          <details className="rounded-md border p-3">
            <summary className="cursor-pointer text-sm font-medium">Test send</summary>
            <ActionForm action={props.test} submitLabel="Send test" pendingLabel="Sending…" className="mt-3">
              <input type="hidden" name="subject" value={subject} />
              <input type="hidden" name="body" value={body} />
              <Field name="to" label={isEmail ? "Send to email" : "Send to mobile"} placeholder={isEmail ? "you@example.com" : "+91 98200 00000"} required />
            </ActionForm>
          </details>
        ) : null}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium">Preview</p>
          <span className="text-xs text-muted-foreground">with {preview.source}</span>
        </div>
        {err ? <p role="alert" className="text-sm text-destructive">{err}</p> : null}
        {preview.unknown?.length ? <p className="text-sm text-destructive">Unknown: {preview.unknown.map((u) => <Badge key={u} variant="destructive" className="mr-1">{`{{${u}}}`}</Badge>)}</p> : null}
        {isEmail && preview.html ? (
          <div className="overflow-hidden rounded-lg border">
            <p className="border-b bg-muted/40 px-3 py-2 text-sm"><span className="text-muted-foreground">Subject:</span> {preview.subject}</p>
            <iframe title="Email preview" srcDoc={preview.html} sandbox="" className="h-[640px] w-full bg-white" />
          </div>
        ) : (
          <div className="rounded-lg bg-[#e7f3e2] p-4">
            {preview.subject && props.channel === "IN_APP" ? <p className="mb-1 font-medium">{preview.subject}</p> : null}
            <p className="max-w-sm whitespace-pre-wrap rounded-lg rounded-tl-none bg-white p-3 text-sm shadow-sm">{preview.text}</p>
          </div>
        )}
      </div>
    </div>
  );
}
