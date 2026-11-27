import { auditTrail } from "@/server/admin/overview";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, PageHeader } from "@/components/shell/page-header";
import { formatDateTime } from "@/lib/format/dates";

export default async function Audit() {
  const rows = await auditTrail.page();
  return (
    <>
      <PageHeader title="Audit log" subtitle="Every write: who, what, before → after" />
      {rows.length === 0 ? <EmptyState>No entries yet.</EmptyState> : (
        <Table>
          <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Who</TableHead><TableHead>Action</TableHead><TableHead>Entity</TableHead><TableHead>Change</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{formatDateTime(r.createdAt)}</TableCell>
                <TableCell>{r.actorKind}</TableCell>
                <TableCell className="font-mono text-xs">{r.action}</TableCell>
                <TableCell className="font-mono text-xs">{r.entityType}:{r.entityId.slice(0, 8)}</TableCell>
                <TableCell className="max-w-md truncate font-mono text-xs">{JSON.stringify(r.after)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
