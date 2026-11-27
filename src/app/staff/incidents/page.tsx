import { Plus } from "lucide-react";
import { incidentLog } from "@/server/caretaker/desk";
import { staffWords } from "@/lib/i18n/server";
import { INCIDENT_WORD, pick } from "@/lib/i18n/staff";
import { SOP_CONTEXT } from "@/lib/sop/actions";
import { formatDateTime } from "@/lib/format/dates";
import { resolveIncidentAction } from "@/app/actions/staff";
import { BigForm } from "@/components/staff/client";
import { BigLink, Empty } from "@/components/staff/ui";
import { SopPanel } from "@/components/staff/sop-panel";
import { cn } from "@/lib/utils";

// access: incidentLog (maintenance.report / maintenance.read / booking.checkin)
export default async function Incidents({ searchParams }: PageProps<"/staff/incidents">) {
  const sp = await searchParams;
  const { rows, canResolve } = await incidentLog.page();
  const { lang, w } = await staffWords();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{w("in.title")}</h1>
      {sp.sent ? <p role="status" className="rounded-xl bg-emerald-50 p-3 text-center text-lg font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">✓</p> : null}
      <BigLink href="/staff/incidents/new" tone="primary" icon={Plus}>{w("in.new")}</BigLink>
      {rows.length ? (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className={cn("space-y-2 rounded-2xl border-2 bg-card p-4", (r.severity === "HIGH" || r.severity === "CRITICAL") && !r.resolvedAt && "border-destructive")}>
              <div className="flex justify-between gap-2">
                <p className="text-lg font-semibold">{pick(lang, INCIDENT_WORD[r.kind], r.kind)}{r.booking ? ` · ${r.booking.code}` : ""}</p>
                <span className={cn("text-sm font-medium", r.resolvedAt ? "text-emerald-700" : "text-amber-700")}>{r.resolvedAt ? w("in.resolved") : w("in.open")}</span>
              </div>
              <p>{r.description}</p>
              <p className="text-sm text-muted-foreground">{formatDateTime(r.occurredAt)} · {r.reportedBy.displayName}{r.unit ? ` · ${r.unit.name}` : ""}</p>
              {r.mediaIds.length ? (
                <div className="flex gap-2 overflow-x-auto">
                  {r.mediaIds.map((m) => (
                    <a key={m} href={`/staff/incidents/photo/${m}`} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element -- private photo served by a guarded route */}
                      <img src={`/staff/incidents/photo/${m}`} alt="" loading="lazy" className="size-20 rounded-lg object-cover" />
                    </a>
                  ))}
                </div>
              ) : null}
              {r.resolution ? <p className="text-sm">✓ {r.resolution}</p> : null}
              {canResolve && !r.resolvedAt ? (
                <details><summary className="cursor-pointer font-medium underline">{w("in.resolved")}…</summary>
                  <BigForm action={resolveIncidentAction.bind(null, r.id)} submit={w("app.save")} className="mt-2"><input name="resolution" className="h-14 w-full rounded-xl border-2 bg-card px-3 text-lg" /></BigForm>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      ) : <Empty>{w("app.none")}</Empty>}
      <SopPanel keys={SOP_CONTEXT.incidents} lang={lang} title={w("app.help")} />
    </div>
  );
}
