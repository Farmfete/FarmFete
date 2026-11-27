import Link from "next/link";
import { importBatches } from "@/server/imports/ops";
import { KIND_LABEL, KIND_NOTES, type Kind } from "@/server/imports/kinds";
import { formatDateTime, todayLocal } from "@/lib/format/dates";
import { stageImportAction } from "@/app/actions/imports";
import { ActionForm, Field, Select } from "@/components/forms/form";
import { EmptyState, PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const ORDER: Kind[] = ["OPENING_BALANCES", "CONTACTS", "ENQUIRIES", "BOOKINGS"];
const STATUS: Record<string, string> = { PREVIEWED: "Checked, not imported", COMPLETED: "Imported", FAILED: "Failed", IMPORTING: "Importing", APPROVED: "Importing" };

// access: importBatches (import.manage: the Owner)
export default async function ImportData() {
  const batches = await importBatches.page();
  return (
    <div className="max-w-5xl space-y-5">
      <PageHeader title="Import data" subtitle="Bring your bookings, clients, queries and opening balances over from Excel or Google Sheets. Every file is checked first; nothing is written until you've seen the preview." />
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <Card>
          <CardHeader><CardTitle>Check a file</CardTitle><CardDescription>Excel (.xlsx) or CSV. From Google Sheets: File → Download → Microsoft Excel.</CardDescription></CardHeader>
          <CardContent>
            <ActionForm action={stageImportAction} submitLabel="Check file">
              <div className="grid gap-3 sm:grid-cols-2">
                <Select name="kind" label="What's in it" options={ORDER.map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
                <Field name="cutover" label="Go-live date" type="date" defaultValue={todayLocal()} required hint="Stays that end before this are history; opening balances are as of the day before" />
              </div>
              <Field name="file" label="File" type="file" accept=".xlsx,.csv" required />
            </ActionForm>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Templates</CardTitle><CardDescription>Your own column names usually work too; the templates show what&apos;s needed. Suggested order: opening balances, clients, queries, bookings.</CardDescription></CardHeader>
          <CardContent>
            <ul className="space-y-3 text-sm">
              {ORDER.map((k) => (
                <li key={k}>
                  { }
                  <a className="font-medium underline underline-offset-4" href={`/admin/import/template/${k.toLowerCase()}`}>{KIND_LABEL[k]} template (.xlsx)</a>
                  <p className="text-muted-foreground">{KIND_NOTES[k][0]}</p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Files</h2>
        {batches.length === 0 ? <EmptyState>Nothing checked yet.</EmptyState> : (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-2">File</th><th>Type</th><th>Checked</th><th className="text-right">Rows</th><th className="text-right">Ready</th><th className="text-right">Problems</th><th>Status</th></tr></thead>
            <tbody className="divide-y">
              {batches.map((b) => (
                <tr key={b.id}>
                  <td className="py-2"><Link className="underline underline-offset-4" href={`/admin/import/${b.id}`}>{b.fileName}</Link></td>
                  <td>{KIND_LABEL[b.kind as Kind]}</td>
                  <td>{formatDateTime(b.createdAt)}</td>
                  <td className="text-right tabular-nums">{b.totalRows}</td>
                  <td className="text-right tabular-nums">{b.status === "COMPLETED" ? b.importedRows : b.validRows}</td>
                  <td className="text-right tabular-nums">{b.failedRows + b.duplicateRows}</td>
                  <td>{STATUS[b.status] ?? b.status.toLowerCase()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

