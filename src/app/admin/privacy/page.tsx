import { dataRequests } from "@/server/privacy/requests";
import { formatDateTime } from "@/lib/format/dates";
import { RETENTION_EXCEPTIONS } from "@/lib/privacy";
import { carryOutAction, rejectRequestAction } from "@/app/actions/privacy";
import { ActionButton, ActionForm, Field } from "@/components/forms/form";
import { PageHeader, EmptyState } from "@/components/shell/page-header";

// access: dataRequests (org.manage: the Owner)
export default async function PrivacyRequests() {
  const rows = await dataRequests.page();
  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title="Privacy requests" subtitle="Guests asking for their data to be erased (DPDP Act). Reply within 30 days." />
      <p className="text-sm text-muted-foreground">Erasure keeps: {RETENTION_EXCEPTIONS.join(" ")}</p>
      {rows.length === 0 ? <EmptyState>No requests.</EmptyState> : (
        <ul className="divide-y rounded-lg border">
          {rows.map((r) => (
            <li key={r.id} className="space-y-2 p-4">
              <p className="font-medium">{r.kind === "DELETE" ? "Erasure" : "Export"} · {r.contact.deletedAt ? "Erased guest" : [r.contact.firstName, r.contact.lastName].filter(Boolean).join(" ")} <span className="text-sm font-normal text-muted-foreground">{r.contact.phoneE164 ?? ""} {r.contact.email ?? ""}</span></p>
              <p className="text-sm text-muted-foreground">Asked {formatDateTime(r.createdAt)} · {r.status.toLowerCase()}{r.completedAt ? ` ${formatDateTime(r.completedAt)}` : ""}</p>
              {r.status === "PENDING" ? (
                <div className="flex flex-wrap items-start gap-4">
                  <ActionButton action={carryOutAction.bind(null, r.id)} label="Erase now" danger confirm="Erase this guest's personal data? This can't be undone." />
                  <details className="text-sm"><summary className="cursor-pointer text-muted-foreground">Refuse</summary><ActionForm action={rejectRequestAction.bind(null, r.id)} submitLabel="Refuse"><Field name="reason" label="Reason" required /></ActionForm></details>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
