import Link from "next/link";
import { importPreview } from "@/server/imports/ops";
import { KIND_NOTES, type Kind } from "@/server/imports/kinds";
import { formatINR as inrFromPaise } from "@/lib/format/money";
import { commitImportAction, discardImportAction } from "@/app/actions/imports";
import { ActionButton } from "@/components/forms/form";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent } from "@/components/ui/card";

const ROW_STATUS: Record<string, { label: string; tone: string }> = {
  VALID: { label: "Ready", tone: "text-emerald-700 dark:text-emerald-400" },
  IMPORTED: { label: "Imported", tone: "text-emerald-700 dark:text-emerald-400" },
  INVALID: { label: "Error", tone: "text-red-700 dark:text-red-400" },
  DUPLICATE_CANDIDATE: { label: "Duplicate", tone: "text-amber-700 dark:text-amber-400" },
  SKIPPED: { label: "Skipped", tone: "text-muted-foreground" },
};

/** The one or two fields that tell a person which row this is. */
function summary(kind: Kind, n: Record<string, unknown> | null, raw: Record<string, string>): string {
  if (!n) return Object.values(raw).filter(Boolean).slice(0, 4).join(" · ");
  if (kind === "CONTACTS") return `${n.name} · ${n.phone}${n.email ? ` · ${n.email}` : ""}`;
  if (kind === "ENQUIRIES") return `${n.date} · ${n.name}${n.checkIn ? ` · for ${n.checkIn}` : ""} · ${String(n.status).toLowerCase()}`;
  if (kind === "BOOKINGS") return `${n.ref} · ${n.name} · ${n.unitName} ${n.checkIn} → ${n.checkOut} · ${inrFromPaise(n.totalPaise as number)}${n.cancelled ? " · cancelled" : n.history ? " · history" : ` · paid ${inrFromPaise(n.paidPaise as number)}`}`;
  return `${n.account} · ${n.debitPaise ? `Dr ${inrFromPaise(n.debitPaise as number)}` : `Cr ${inrFromPaise(n.creditPaise as number)}`}`;
}

// access: importPreview (import.manage: the Owner)
export default async function ImportPreview({ params, searchParams }: PageProps<"/admin/import/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const p = await importPreview.page(id, sp.show === "problems" ? "problems" : "all");
  const b = p.batch;
  const kind = b.kind as Kind;
  const ready = b.status === "PREVIEWED" && b.validRows > 0 && p.batchErrors.length === 0;
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title={`${p.label}: ${b.fileName}`} subtitle={b.status === "COMPLETED" ? `Imported ${b.importedRows} rows.` : `Go-live ${p.cutover}. Dry run: nothing has been written yet.`} />
      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-4">
          <div><p className="text-sm text-muted-foreground">Rows</p><p className="text-2xl tabular-nums">{b.totalRows}</p></div>
          <div><p className="text-sm text-muted-foreground">{b.status === "COMPLETED" ? "Imported" : "Ready to import"}</p><p className="text-2xl tabular-nums">{b.status === "COMPLETED" ? b.importedRows : b.validRows}</p></div>
          <div><p className="text-sm text-muted-foreground">Already here / repeated</p><p className="text-2xl tabular-nums">{b.duplicateRows}</p></div>
          <div><p className="text-sm text-muted-foreground">With errors</p><p className="text-2xl tabular-nums">{b.failedRows}</p></div>
        </CardContent>
      </Card>
      {p.bookings ? <p className="text-sm">{p.bookings.history} past stays (history, no money in the books) · {p.bookings.upcoming} stays to come: advances {inrFromPaise(p.bookings.advancesPaise)} (into guest advances), balance still to collect {inrFromPaise(p.bookings.duePaise)} · {p.bookings.cancelled} cancelled.</p> : null}
      {p.opening ? <p className="text-sm">Debits {inrFromPaise(p.opening.debit)} · credits {inrFromPaise(p.opening.credit)}{p.opening.debit === p.opening.credit ? " · balanced" : ""}. Posted as one journal entry dated the day before go-live.</p> : null}
      {b.status === "APPROVED" || b.status === "IMPORTING" ? <p role="status" className="rounded-md border p-4 text-sm">Importing now. Refresh this page in a minute.</p> : null}
      {p.failure ? <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:bg-red-950/40 dark:text-red-200">The import stopped and nothing was written: {p.failure}. Check the file again, or contact support with this message.</p> : null}
      {p.batchErrors.length ? <ul role="alert" className="list-disc space-y-1 rounded-md border border-red-300 bg-red-50 p-4 pl-8 text-sm text-red-900 dark:bg-red-950/40 dark:text-red-200">{p.batchErrors.map((e) => <li key={e}>{e}</li>)}</ul> : null}
      {p.unmatchedHeaders.length ? <p className="text-sm text-muted-foreground">Columns not used: {p.unmatchedHeaders.join(", ")}.</p> : null}
      <details className="text-sm text-muted-foreground"><summary className="cursor-pointer">How {p.label.toLowerCase()} are imported</summary><ul className="mt-2 list-disc space-y-1 pl-5">{KIND_NOTES[kind].map((n) => <li key={n}>{n}</li>)}</ul></details>
      {b.status === "PREVIEWED" ? (
        <div className="flex flex-wrap items-center gap-4">
          {ready ? <ActionButton action={commitImportAction.bind(null, b.id)} label={`Import ${b.validRows} row${b.validRows === 1 ? "" : "s"}`} pendingLabel="Importing…" confirm={`Import ${b.validRows} ${p.label.toLowerCase()}? Rows with errors or duplicates are skipped.`} /> : null}
          <ActionButton action={discardImportAction.bind(null, b.id)} label="Discard" danger />
          <span className="text-sm text-muted-foreground">To fix rows, correct the file and check it again.</span>
        </div>
      ) : null}
      <div className="flex gap-4 text-sm">
        <Link className={sp.show === "problems" ? "underline underline-offset-4" : "font-medium"} href={`/admin/import/${b.id}`}>All rows</Link>
        <Link className={sp.show === "problems" ? "font-medium" : "underline underline-offset-4"} href={`/admin/import/${b.id}?show=problems`}>Only problems</Link>
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-muted-foreground"><tr><th className="w-14 py-2">Line</th><th className="w-24">Status</th><th>Row</th><th>What&apos;s wrong</th></tr></thead>
        <tbody className="divide-y">
          {p.rows.map((r) => (
            <tr key={r.rowNumber} className="align-top">
              <td className="py-2 tabular-nums">{r.rowNumber}</td>
              <td className={ROW_STATUS[r.status]?.tone}>{ROW_STATUS[r.status]?.label ?? r.status}</td>
              <td>{summary(kind, r.normalised as Record<string, unknown> | null, r.raw as Record<string, string>)}</td>
              <td className="text-muted-foreground">{r.errors.join("; ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {p.rows.length === 1000 ? <p className="text-sm text-muted-foreground">Showing the first 1,000 rows.</p> : null}
    </div>
  );
}
