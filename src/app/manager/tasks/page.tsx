import Link from "next/link";
import { currentActor } from "@/lib/access/guard";
import { taskBoard } from "@/server/bookings/backoffice";
import { addDays, assertDate, formatDate, localDate, todayLocal } from "@/lib/format/dates";
import { taskStateAction } from "@/app/actions/backoffice";
import { ActionButton } from "@/components/forms/form";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { cn } from "@/lib/utils";

const ROLE = { HOUSEKEEPING: "Caretaker / housekeeping", KITCHEN: "Kitchen", MANAGER: "Manager", OWNER_ADMIN: "Owner", CUSTOM: "Other" } as Record<string, string>;
const time = (d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(d);
const valid = (v: unknown) => { if (typeof v !== "string") return null; try { assertDate(v); return v; } catch { return null; } };

type Task = Awaited<ReturnType<typeof taskBoard.page>>["tasks"][number];

// access: taskBoard (task.read); state changes are guarded ops (task.work / task.manage)
export default async function TaskBoard({ searchParams }: PageProps<"/manager/tasks">) {
  const sp = await searchParams;
  const from = valid(sp.from) ?? todayLocal();
  const days = 3;
  const { tasks, overdue } = await taskBoard.page(from, days);
  const actor = await currentActor();
  const canManage = actor.kind === "staff" && actor.permissions.has("task.manage");
  const columns = Array.from({ length: days }, (_, i) => addDays(from, i));

  const card = (t: Task) => (
    <li key={t.id} className={cn("space-y-1 rounded-md border bg-card p-2 text-sm", t.priority === "HIGH" || t.priority === "CRITICAL" ? "border-l-4 border-l-amber-500" : "")}>
      <div className="flex items-start justify-between gap-2">
        <span className="font-medium">{t.title}</span>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{time(t.dueAt)}</span>
      </div>
      <div className="text-xs text-muted-foreground">
        {t.unit?.name ? `${t.unit.name} · ` : ""}{t.assignee?.displayName ?? (t.assigneeRole ? ROLE[t.assigneeRole] : "Anyone")}
        {t.booking ? <> · <Link href={`/manager/bookings/${t.booking.code}`} className="underline">{t.booking.code}</Link></> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <span className="text-xs">{t.state.replace(/_/g, " ").toLowerCase()}</span>
        {t.state === "SCHEDULED" || t.state === "ASSIGNED" || t.state === "ACCEPTED" || t.state === "REOPENED" ? <ActionButton action={taskStateAction.bind(null, t.id, "IN_PROGRESS")} label="Start" /> : null}
        {t.state !== "SUBMITTED" && t.state !== "APPROVED" ? <ActionButton action={taskStateAction.bind(null, t.id, "SUBMITTED")} label="Done" /> : null}
        {canManage && t.state === "SUBMITTED" ? <Link href="/staff/approvals" className="text-xs underline">Check and approve</Link> : null}
      </div>
    </li>
  );

  return (
    <div className="space-y-4">
      <PageHeader title="Task board" subtitle="Room prep, set-ups and deep cleans are created automatically from bookings and follow them when dates change.">
        <div className="flex items-center gap-2 text-sm">
          {canManage ? <Link href="/staff/tasks/new" className="rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground">+ Assign a task</Link> : null}
          {canManage ? <Link href="/staff/approvals" className="underline">Check finished tasks</Link> : null}
          <Link href={`/manager/tasks?from=${addDays(from, -days)}`} className="underline">Earlier</Link>
          <Link href="/manager/tasks" className="underline">Today</Link>
          <Link href={`/manager/tasks?from=${addDays(from, days)}`} className="underline">Later</Link>
        </div>
      </PageHeader>
      {overdue.length ? (
        <section aria-labelledby="overdue">
          <h2 id="overdue" className="mb-2 text-sm font-semibold text-destructive">Overdue ({overdue.length})</h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{overdue.map(card)}</ul>
        </section>
      ) : null}
      <div className="grid gap-4 md:grid-cols-3">
        {columns.map((d) => {
          const list = tasks.filter((t) => localDate(t.dueAt) === d);
          return (
            <section key={d} aria-labelledby={`d-${d}`} className="space-y-2">
              <h2 id={`d-${d}`} className="text-sm font-semibold">{d === todayLocal() ? "Today · " : ""}{formatDate(d)}</h2>
              {list.length ? <ul className="space-y-2">{list.map(card)}</ul> : <EmptyState>No tasks.</EmptyState>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
