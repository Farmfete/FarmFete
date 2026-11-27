import Link from "next/link";
import { Plus } from "lucide-react";
import { unitList, UNIT_KIND_LABEL } from "@/server/property/units";
import { EmptyState, PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { guardPage } from "@/lib/access/guard";

// access: property.manage (Owner). unitList itself needs only inventory.read.
export default async function Units() {
  await guardPage({ perm: "property.manage" }, async () => null);
  const units = await unitList.page();
  // whole-property units first, each followed by its children
  const roots = units.filter((u) => !u.parentUnitId);
  const ordered = roots.flatMap((r) => [r, ...units.filter((c) => c.parentUnitId === r.id)]);
  return (
    <div className="space-y-4">
      <PageHeader title="Units" subtitle="Cottages, rooms and lawns, and the whole-property unit that contains them">
        <Link href="/admin/units/new" className={buttonVariants({ size: "sm" })}><Plus aria-hidden /> Add unit</Link>
      </PageHeader>
      {ordered.length === 0 ? <EmptyState>No units yet.</EmptyState> : (
        <Table>
          <TableHeader><TableRow><TableHead>Unit</TableHead><TableHead>Type</TableHead><TableHead>Guests</TableHead><TableHead>Bedrooms / beds</TableHead><TableHead>Photos</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>
            {ordered.map((u) => (
              <TableRow key={u.id}>
                <TableCell className={u.parentUnitId ? "pl-8" : "font-medium"}>
                  <Link href={`/admin/units/${u.id}`} className="underline-offset-4 hover:underline">{u.name}</Link>
                  {u.parent ? <span className="block text-xs text-muted-foreground">in {u.parent.name}</span> : null}
                </TableCell>
                <TableCell>{UNIT_KIND_LABEL[u.kind]}</TableCell>
                <TableCell>{u.baseOccupancy}–{u.maxOccupancy}</TableCell>
                <TableCell>{u.bedrooms} / {u.bedCount}</TableCell>
                <TableCell>{u._count.mediaAssets}</TableCell>
                <TableCell className="space-x-1">
                  <Badge variant={u.isActive ? "default" : "secondary"}>{u.isActive ? "Active" : "Inactive"}</Badge>
                  {u.isActive && !u.sellOnline ? <Badge variant="outline">Offline only</Badge> : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
