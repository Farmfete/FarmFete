import Link from "next/link";
import { duplicateClients } from "@/server/crm/clients";
import { formatPhone } from "@/lib/format/phone";
import { mergeAction } from "@/app/actions/crm";
import { ActionButton } from "@/components/forms/form";
import { PageHeader, EmptyState } from "@/components/shell/page-header";

// access: duplicateClients (crm.read + Owner only); merging is mergeClients (Owner only, audit-logged)
export default async function Duplicates() {
  const groups = await duplicateClients.page();
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link href="/manager/clients" className="text-sm underline">All clients</Link>
      <PageHeader title="Possible duplicates" subtitle="Same email, same phone (last 10 digits), or same full name and city. Keep the first (oldest) profile unless another is more complete; merging moves bookings, queries, notes and consents and is logged." />
      {groups.length === 0 ? <EmptyState>No duplicates found.</EmptyState> : (
        <ul className="space-y-3">
          {groups.map((g, i) => (
            <li key={i} className="rounded-lg border p-3">
              <p className="mb-2 text-sm font-medium">{g.reason}</p>
              <ul className="space-y-2">
                {g.clients.map((c, j) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span><Link href={`/manager/clients/${c.id}`} className="font-medium underline">{c.name}</Link> <span className="text-muted-foreground">{[c.phone ? formatPhone(c.phone) : null, c.email, c.city].filter(Boolean).join(" · ")}</span>{j === 0 ? <span className="ml-2 rounded bg-muted px-1.5 text-xs">keep</span> : null}</span>
                    {j > 0 ? <ActionButton action={mergeAction.bind(null, g.clients[0].id, c.id)} label={`Merge into ${g.clients[0].name}`} confirm={`Merge ${c.name} into ${g.clients[0].name}? This can't be undone.`} danger /> : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
