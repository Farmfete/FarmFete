import Link from "next/link";
import { templatesOverview } from "@/server/notify/admin";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { NotifyTabs } from "@/components/notify/tabs";
import { cn } from "@/lib/utils";

const GROUPS = { guest: "Guest journey", staff: "Staff alerts", marketing: "Marketing (opt-out respected)" } as const;
const CH = { EMAIL: "Email", WHATSAPP: "WhatsApp", SMS: "SMS", IN_APP: "In-app" } as const;

export default async function Notifications() {
  const list = await templatesOverview.page();
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Messages" subtitle="Every message the system sends: wording, on/off, WhatsApp approval, and what went out." />
      <NotifyTabs current="/admin/notifications" />
      {(Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((g) => (
        <section key={g} className="mb-8">
          <h2 className="mb-2 text-sm font-semibold text-muted-foreground">{GROUPS[g]}</h2>
          <div className="divide-y rounded-lg border bg-card">
            {list.filter((t) => t.group === g).map((t) => (
              <div key={t.key} className="grid gap-2 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
                <div>
                  <p className="font-medium">{t.title}</p>
                  <p className="text-sm text-muted-foreground">{t.when}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {t.channels.map((c) => (
                    <Link key={c.channel} href={`/admin/notifications/${t.key}/${c.channel}`} className={cn("rounded-md border px-2.5 py-1.5 text-sm hover:border-primary", !c.enabled && "opacity-60")}>
                      <span className="font-medium">{CH[c.channel]}</span>{" "}
                      {!c.enabled ? <Badge variant="outline">off</Badge> : c.channel === "WHATSAPP" ? <Badge variant={c.approval === "approved" ? "secondary" : "outline"}>{c.approval === "approved" ? "approved" : c.approval}</Badge> : null}
                      {c.sent30 || c.failed30 ? <span className="ml-1 text-xs text-muted-foreground">{c.sent30} sent{c.failed30 ? ` · ${c.failed30} not sent` : ""} (30 days)</span> : null}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
      <p className="text-sm text-muted-foreground">WhatsApp only sends on templates Meta has approved. Submit each WhatsApp text in Meta Business Manager with the same name, then use <Link className="underline" href="/admin/notifications/settings">Sync approvals</Link>. Until then guests get the email, or an SMS if they have no email.</p>
    </div>
  );
}
