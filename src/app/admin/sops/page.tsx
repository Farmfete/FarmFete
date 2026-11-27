import Link from "next/link";
import { Plus } from "lucide-react";
import { sopAdminList } from "@/server/staff/sops";
import { SOP_ACTIONS, isSopAction } from "@/lib/sop/actions";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";

const ROLE: Record<string, string> = { HOUSEKEEPING: "Caretaker", KITCHEN: "Kitchen", MANAGER: "Manager" };

// access: sopAdminList (property.manage)
export default async function AdminSops() {
  const rows = await sopAdminList.page();
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="SOPs: what to do if…" subtitle="Shown to staff on their phones, in English and Hindi, next to the screen they're on. Start from these and make them yours: names, numbers, rules.">
        <Link href="/admin/sops/new" className={buttonVariants({ size: "sm" })}><Plus aria-hidden /> New SOP</Link>
      </PageHeader>
      <ul className="divide-y rounded-lg border">
        {rows.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
            <div>
              <Link href={`/admin/sops/${s.id}`} className="font-medium underline-offset-4 hover:underline">{s.titleEn}</Link>
              <span className="ml-2 text-sm text-muted-foreground">{s.titleHi}</span>
              <div className="mt-1 text-xs text-muted-foreground">Buttons: {s.actions.filter(isSopAction).map((a) => SOP_ACTIONS[a].en).join(", ") || "none"}</div>
            </div>
            <div className="flex flex-wrap gap-1">
              {s.roles.length ? s.roles.map((r) => <Badge key={r} variant="secondary">{ROLE[r] ?? r}</Badge>) : <Badge variant="secondary">Everyone</Badge>}
              {!s.isActive ? <Badge variant="outline">Off</Badge> : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
