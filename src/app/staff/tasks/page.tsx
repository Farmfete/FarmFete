import { myTasks } from "@/server/tasks/my-tasks";
import { staffWords } from "@/lib/i18n/server";
import { formatDateTime, localDate, todayLocal } from "@/lib/format/dates";
import { taskAction } from "@/app/actions/staff";
import { BigForm } from "@/components/staff/client";
import { BigLink, Empty } from "@/components/staff/ui";
import { cn } from "@/lib/utils";

/** Read once per request (kept out of the component body). */
function clockNow() {
  return new Date().getTime();
}

// access: myTasks (task.work); Start/Done post to setTaskState (task.work)
export default async function Tasks() {
  const tasks = await myTasks.page();
  const { w } = await staffWords();
  const today = todayLocal();
  const now = clockNow();
  const due = tasks.filter((t) => localDate(t.dueAt) <= today);
  const later = tasks.filter((t) => localDate(t.dueAt) > today);
  const card = (t: (typeof tasks)[number]) => (
    <li key={t.id} className={cn("space-y-2 rounded-2xl border-2 bg-card p-4", t.dueAt.getTime() < now && t.state !== "SUBMITTED" && "border-destructive", (t.priority === "HIGH" || t.priority === "CRITICAL") && "border-l-8 border-l-amber-500")}>
      <p className="text-lg font-semibold">{t.title}</p>
      <p className="text-sm text-muted-foreground">{formatDateTime(t.dueAt)}{t.unit ? ` · ${t.unit.name}` : ""}{t.dueAt.getTime() < now && t.state !== "SUBMITTED" ? ` · ${w("tk.overdue")}` : ""}</p>
      {t.state === "SUBMITTED" ? <p className="font-semibold text-emerald-700">✓ {w("tk.done")}</p> : (
        <div className="grid grid-cols-2 gap-2">
          {t.state !== "IN_PROGRESS" ? <BigForm action={taskAction.bind(null, t.id, "IN_PROGRESS")} submit={w("tk.start")} tone="default" /> : <span />}
          <BigForm action={taskAction.bind(null, t.id, "SUBMITTED")} submit={`✓ ${w("tk.done")}`} />
        </div>
      )}
    </li>
  );
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{w("tk.title")}</h1>
      <BigLink href="/staff/incidents" tone="quiet">{w("in.title")}</BigLink>
      {due.length ? <ul className="space-y-3">{due.map(card)}</ul> : <Empty>{w("app.none")}</Empty>}
      {later.length ? <><h2 className="text-lg font-bold">{w("ct.later")}</h2><ul className="space-y-3">{later.map(card)}</ul></> : null}
    </div>
  );
}
