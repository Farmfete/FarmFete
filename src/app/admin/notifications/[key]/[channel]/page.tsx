import Link from "next/link";
import { notFound } from "next/navigation";
import { templateDetail } from "@/server/notify/admin";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { ActionButton } from "@/components/forms/form";
import { TemplateEditor } from "@/components/notify/template-editor";
import { formatDateTime } from "@/lib/format/dates";
import type { Channel } from "@/lib/notify/templates";
import { previewAction, saveTemplateAction, testSendAction, toggleTemplateAction } from "../../actions";

const CH: Record<string, string> = { EMAIL: "Email", WHATSAPP: "WhatsApp", SMS: "SMS", IN_APP: "In-app" };

export default async function TemplatePage({ params }: PageProps<"/admin/notifications/[key]/[channel]">) {
  const { key, channel: raw } = await params;
  const channel = raw.toUpperCase() as Channel;
  if (!CH[channel]) notFound();
  const d = await templateDetail.page(decodeURIComponent(key), channel);
  const t = d.template;
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Link href="/admin/notifications" className="text-sm underline">← Messages</Link>
      <PageHeader title={`${d.def.title} · ${CH[channel]}`} subtitle={d.def.when}>
        <div className="flex items-center gap-2">
          {t.enabled ? <Badge>On</Badge> : <Badge variant="outline">Off</Badge>}
          {channel === "WHATSAPP" ? <Badge variant={t.whatsapp?.approved ? "secondary" : "outline"}>{t.whatsapp?.approved ? "Meta approved" : "not approved yet"}</Badge> : null}
          <ActionButton action={toggleTemplateAction.bind(null, d.def.key, channel, !t.enabled)} label={t.enabled ? "Switch off" : "Switch on"} danger={t.enabled} confirm={t.enabled ? "Stop sending this message? It will be logged as skipped." : undefined} />
        </div>
      </PageHeader>
      <p className="text-sm text-muted-foreground">
        {t.version ? `Version ${t.version}` : "Built-in wording (not edited yet)"}.
        {d.def.attach ? ` Email attaches the ${d.def.attach === "bill" ? "bill / invoice" : "payment receipt"} PDF.` : ""}
        {channel === "WHATSAPP" && !t.whatsapp?.approved ? " Until Meta approves it, guests get the email instead (or an SMS when there's no email)." : ""}
      </p>
      <TemplateEditor
        channel={channel}
        initial={{ subject: t.subject, body: t.body, providerTemplateName: t.whatsapp?.name ?? null, providerParams: t.whatsapp?.params ?? [], providerLanguage: t.whatsapp?.language ?? "en" }}
        variables={d.def.variables}
        initialPreview={{ subject: d.preview.subject, text: d.preview.text, html: d.preview.html, missing: d.preview.missing, source: d.preview.source }}
        save={saveTemplateAction.bind(null, d.def.key, channel)}
        test={testSendAction.bind(null, d.def.key, channel)}
        preview={previewAction.bind(null, d.def.key, channel)}
      />
      {d.history.length ? (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">History</summary>
          <ul className="mt-2 space-y-1 text-muted-foreground">{d.history.map((h) => <li key={h.version}>v{h.version} · {formatDateTime(h.createdAt)}{h.providerApproval ? ` · ${h.providerApproval}` : ""}</li>)}</ul>
        </details>
      ) : null}
    </div>
  );
}
