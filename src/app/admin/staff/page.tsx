import { guardPage } from "@/lib/access/guard";
import { staffList } from "@/server/staff/invite";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shell/page-header";
import { InviteForm } from "./invite-form";

export default async function StaffAdmin() {
  const [members, properties] = await Promise.all([
    staffList.page(),
    guardPage({ perm: "staff.invite" }, ({ db }) => db.property.findMany({ select: { id: true, name: true } })),
  ]);
  return (
    <>
      <PageHeader title="Staff" subtitle="Invite-only. The role is set when you invite." />
      <Card className="mb-6">
        <CardHeader><CardTitle>Invite someone</CardTitle><CardDescription>They get an email to set their password.</CardDescription></CardHeader>
        <CardContent><InviteForm properties={properties} /></CardContent>
      </Card>
      <Table>
        <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead>Role</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
        <TableBody>
          {members.map((m) => (
            <TableRow key={m.id}>
              <TableCell>{m.displayName}</TableCell>
              <TableCell>{m.user.email}</TableCell>
              <TableCell>{m.role.name}</TableCell>
              <TableCell><Badge variant={m.status === "ACTIVE" ? "default" : "secondary"}>{m.status.toLowerCase()}</Badge></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}
