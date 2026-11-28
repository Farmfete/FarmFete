import Link from "next/link";
import { assignOptions } from "@/server/tasks/assign";
import { assignTaskAction } from "@/app/actions/staff";
import { BigForm } from "@/components/staff/client";

const input = "h-14 w-full rounded-xl border-2 bg-card px-3 text-lg";
const ROLE: Record<string, string> = { OWNER_ADMIN: "Owner", MANAGER: "Manager", HOUSEKEEPING: "Caretaker", KITCHEN: "Kitchen", CUSTOM: "Staff" };

// access: assignOptions (task.manage); posts to assignTask (task.manage)
export default async function AssignTask() {
  const o = await assignOptions.page();
  const staff = o.people.filter((p) => p.baseRole !== "OWNER_ADMIN");
  return (
    <div className="space-y-4">
      <Link href="/staff/tasks" className="text-base underline">‹ Tasks</Link>
      <h1 className="text-2xl font-bold">Assign a task</h1>
      <p className="text-muted-foreground">They get a notification straight away (in the app and on WhatsApp). When it&apos;s done they send photos, and you check it under Approvals.</p>
      <BigForm action={assignTaskAction} submit="Assign and notify" reset>
        <label className="block space-y-1"><span className="font-medium">Who does it</span>
          <select name="assigneeMembershipId" required defaultValue="" className={input}>
            <option value="" disabled>Choose a person</option>
            {(staff.length ? staff : o.people).map((p) => <option key={p.id} value={p.id}>{p.name} ({ROLE[p.baseRole] ?? p.role})</option>)}
          </select>
        </label>
        <label className="block space-y-1"><span className="font-medium">What needs doing</span><input name="title" required maxLength={120} placeholder="e.g. Clean the pool filter" className={input} /></label>
        <label className="block space-y-1"><span className="font-medium">Details (optional)</span><textarea name="notes" rows={3} maxLength={1000} className="w-full rounded-xl border-2 bg-card p-3 text-lg" /></label>
        <label className="block space-y-1"><span className="font-medium">Where (optional)</span>
          <select name="unitId" defaultValue="" className={input}><option value="">Whole farm</option>{o.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1"><span className="font-medium">Due date</span><input type="date" name="dueDate" required defaultValue={o.today} min={o.today} className={input} /></label>
          <label className="block space-y-1"><span className="font-medium">By</span><input type="time" name="dueTime" required defaultValue="18:00" className={input} /></label>
        </div>
        <label className="block space-y-1"><span className="font-medium">Priority</span>
          <select name="priority" defaultValue="NORMAL" className={input}><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option><option value="CRITICAL">Urgent</option></select>
        </label>
        <label className="flex min-h-14 items-center gap-3 rounded-xl border-2 bg-card px-3 text-base font-semibold"><input type="checkbox" name="photoRequired" defaultChecked className="size-5" />Photo needed when it&apos;s done</label>
      </BigForm>
    </div>
  );
}
