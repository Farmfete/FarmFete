import { myTasks } from "@/server/tasks/my-tasks";
import { currentActor } from "@/lib/access/guard";
import { staffWords } from "@/lib/i18n/server";
import { formatDateTime, localDate, todayLocal } from "@/lib/format/dates";
import { submitTaskAction, taskAction } from "@/app/actions/staff";
import { BigForm, PhotoInput } from "@/components/staff/client";
import { BigLink, Empty } from "@/components/staff/ui";
import { cn } from "@/lib/utils";

/** Read once per request (kept out of the component body). */
function clockNow() {
  return new Date().getTime();
}

// access: myTasks (task.work); Start posts to setTaskState, sending to submitTask (task.work)
export default async function Tasks() {
  const tasks = await myTasks.page();
  const actor = await currentActor();
  const canAssign = actor.kind === "staff" && actor.permissions.has("task.manage");
  const { w } = await staffWords();
  const today = todayLocal();
  const now = clockNow();
  const due = tasks.filter((t) => localDate(t.dueAt) <= today);
  const later = tasks.filter((t) => localDate(t.dueAt) > today);
  const card = (t: (typeof tasks)[number]) => {
    const late = t.dueAt.getTime() < now && t.state !== "SUBMITTED";
    return (
      <li key={t.id} className={cn("space-y-2 rounded-2xl border-2 bg-card p-4", late && "border-destructive", (t.priority === "HIGH" || t.priority === "CRITICAL") && "border-l-8 border-l-amber-500")}>
        <p className="text-lg font-semibold">{t.title}</p>
        <p className="text-sm text-muted-foreground">{formatDateTime(t.dueAt)}{t.unit ? ` · ${t.unit.name}` : ""}{late ? ` · ${w("tk.overdue")}` : ""}{t.photoRequired ? ` · 📷 ${w("tk.photoNeeded")}` : ""}</p>
        {t.notes ? <p className="whitespace-pre-line text-base">{t.notes}</p> : null}
        {t.state === "REOPENED" && t.reviewNote ? <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-950"><span className="font-semibold">{w("tk.sentBack")}:</span> {t.reviewNote}</p> : null}
        {t.state === "SUBMITTED" ? <p className="font-semibold text-emerald-700">✓ {w("tk.waiting")}</p> : (
          <>
            {t.state !== "IN_PROGRESS" ? <BigForm action={taskAction.bind(null, t.id, "IN_PROGRESS")} submit={w("tk.start")} tone="default" /> : null}
            <details className="rounded-xl border-2" open={t.state === "IN_PROGRESS" || t.state === "REOPENED"}>
              <summary className="flex min-h-14 cursor-pointer items-center justify-center text-lg font-semibold">✓ {w("tk.finish")}</summary>
              <BigForm action={submitTaskAction.bind(null, t.id)} submit={w("tk.send")} className="p-3">
                <PhotoInput name="photos" label={w("tk.photos")} multiple required={t.photoRequired} />
                <label className="block space-y-1"><span className="font-medium">{w("tk.note")}</span><textarea name="note" rows={2} maxLength={600} className="w-full rounded-xl border-2 bg-card p-3 text-lg" /></label>
              </BigForm>
            </details>
          </>
        )}
      </li>
    );
  };
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{w("tk.title")}</h1>
      {canAssign ? <BigLink href="/staff/tasks/new" tone="primary">+ {w("tk.assign")}</BigLink> : null}
      <BigLink href="/staff/incidents" tone="quiet">{w("in.title")}</BigLink>
      {due.length ? <ul className="space-y-3">{due.map(card)}</ul> : <Empty>{w("app.none")}</Empty>}
      {later.length ? <><h2 className="text-lg font-bold">{w("ct.later")}</h2><ul className="space-y-3">{later.map(card)}</ul></> : null}
    </div>
  );
}
