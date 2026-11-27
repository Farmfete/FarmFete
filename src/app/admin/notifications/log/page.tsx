import Link from "next/link";
import { sendLog } from "@/server/notify/admin";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { NotifyTabs } from "@/components/notify/tabs";
import { TEMPLATES } from "@/lib/notify/templates";
import { formatDateTime } from "@/lib/format/dates";

const STATE: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  QUEUED: { label: "queued", variant: "outline" }, UNKNOWN: { label: "sending", variant: "outline" }, SENT: { label: "sent", variant: "secondary" },
  DELIVERED: { label: "delivered", variant: "default" }, READ: { label: "read", variant: "default" }, FAILED: { label: "failed", variant: "destructive" },
};
const CH: Record<string, string> = { EMAIL: "Email", WHATSAPP: "WhatsApp", SMS: "SMS", IN_APP: "In-app" };
const sel = "h-9 rounded-md border bg-transparent px-2 text-sm";

export default async function SendLog({ searchParams }: PageProps<"/admin/notifications/log">) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined) || undefined;
  const f = { channel: one("channel") as never, state: one("state") as never, template: one("template"), q: one("q"), audience: one("audience") as never, page: Number(one("page") ?? 1) || 1 };
  const log = await sendLog.page(f);
  const qs = (page: number) => `?${new URLSearchParams(Object.entries({ ...f, page: String(page) }).filter(([, v]) => v !== undefined && v !== "") as [string, string][])}`;
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Messages" subtitle={`${log.total.toLocaleString("en-IN")}${log.more ? "+" : ""} messages`} />
      <NotifyTabs current="/admin/notifications/log" />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <select name="audience" defaultValue={f.audience ?? ""} className={sel} aria-label="Audience"><option value="">Guests and staff</option><option value="guest">Guests</option><option value="staff">Staff</option></select>
        <select name="channel" defaultValue={f.channel ?? ""} className={sel} aria-label="Channel"><option value="">All channels</option>{Object.entries(CH).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select name="state" defaultValue={f.state ?? ""} className={sel} aria-label="Status"><option value="">Any status</option>{Object.entries(STATE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
        <select name="template" defaultValue={f.template ?? ""} className={sel} aria-label="Template"><option value="">Any template</option>{TEMPLATES.map((t) => <option key={t.key} value={t.key}>{t.title}</option>)}</select>
        <input name="q" defaultValue={f.q ?? ""} placeholder="Recipient or event" className={`${sel} w-48`} aria-label="Search" />
        <button className="h-9 rounded-md border px-3 text-sm">Filter</button>
      </form>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr><th className="px-3 py-2 font-medium">When</th><th className="px-3 py-2 font-medium">Channel</th><th className="px-3 py-2 font-medium">Template</th><th className="px-3 py-2 font-medium">Recipient</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 font-medium">Details</th></tr>
          </thead>
          <tbody className="divide-y">
            {log.rows.map((r) => {
              const s = STATE[r.state] ?? { label: r.state.toLowerCase(), variant: "outline" as const };
              const title = TEMPLATES.find((t) => t.key === r.templateKey)?.title ?? r.event;
              return (
                <tr key={r.id} className="align-top">
                  <td className="whitespace-nowrap px-3 py-2">{formatDateTime(r.sentAt ?? r.failedAt ?? r.createdAt)}{r.scheduledFor > r.createdAt && r.state === "QUEUED" ? <span className="block text-xs text-muted-foreground">due {formatDateTime(r.scheduledFor)}</span> : null}</td>
                  <td className="px-3 py-2">{CH[r.channel]}{r.fallbackOfId ? <span className="block text-xs text-muted-foreground">fallback</span> : null}</td>
                  <td className="px-3 py-2">{title}{r.templateVersion ? <span className="text-xs text-muted-foreground"> v{r.templateVersion}</span> : null}<span className="block text-xs text-muted-foreground">{r.audience}</span></td>
                  <td className="px-3 py-2 font-mono text-xs">{r.channel === "IN_APP" ? "staff app" : r.recipient}</td>
                  <td className="px-3 py-2">
                    <Badge variant={r.suppressedReason ? "outline" : s.variant}>{r.suppressedReason ? "skipped" : s.label}</Badge>
                    {r.ackRequired ? <span className="mt-1 block text-xs text-muted-foreground">{r.acknowledgedAt ? `ack ${formatDateTime(r.acknowledgedAt)}` : r.escalatedAt ? "escalated" : "awaiting ack"}</span> : null}
                  </td>
                  <td className="max-w-md px-3 py-2">
                    {r.subject ? <p className="font-medium">{r.subject}</p> : null}
                    {r.suppressedReason ? <p className="text-xs text-muted-foreground">{r.suppressedReason}</p> : null}
                    {r.error && !r.suppressedReason ? <p className="text-xs text-destructive">{r.error}</p> : null}
                    {r.preview ? <details><summary className="cursor-pointer text-xs text-muted-foreground">message</summary><p className="whitespace-pre-wrap text-xs">{r.preview}</p></details> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {log.rows.length === 0 ? <p className="p-6 text-center text-muted-foreground">Nothing matches.</p> : null}
      </div>
      <div className="mt-3 flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Page {log.page} of {log.pages}</span>
        <span className="flex gap-3">{log.page > 1 ? <Link className="underline" href={qs(log.page - 1)}>Newer</Link> : null}{log.page < log.pages ? <Link className="underline" href={qs(log.page + 1)}>Older</Link> : null}</span>
      </div>
    </div>
  );
}
