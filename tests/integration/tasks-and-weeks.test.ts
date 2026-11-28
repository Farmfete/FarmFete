/**
 * Assigned tasks (ADR-0015): owner/manager assigns to a person who alone is alerted; done needs
 * the photo; the checker approves or sends back (alerting the person). And the week-by-week
 * price planner: a week's change prices those nights for that villa only, and can be removed.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheTag: () => {}, cacheLife: () => {}, updateTag: () => {}, revalidateTag: () => {}, revalidatePath: () => {} }));

import { addDays, todayLocal } from "@/lib/format/dates";
import { memoryStorage } from "@/server/storage";
import { assignOptions, assignTask, reviewTask, submitTask, tasksToReview } from "@/server/tasks/assign";
import { myTasks } from "@/server/tasks/my-tasks";
import { setTaskState } from "@/server/bookings/backoffice";
import { applyWeekChange, mondayOf, weekPlanner } from "@/server/pricing/admin";
import { planEvent } from "@/server/notify/plan";
import { db, seed, staffActor } from "../support/actors";

const storage = memoryStorage();
const photo = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 4, 5, 6, Math.floor(Math.random() * 255)])], "done.jpg", { type: "image/jpeg" });
const today = () => todayLocal("Asia/Kolkata");
async function recipientsOf(dedupeKey: string) {
  const e = await db().outboxEvent.findFirstOrThrow({ where: { dedupeKey } });
  const planned = await planEvent(db(), e as never);
  return [...new Set(planned.filter((p) => p.channel === "IN_APP").map((p) => p.membershipId))];
}

describe("assigned tasks", () => {
  it("assign → only the assignee is alerted → photo required → approve", async () => {
    const mgr = await staffActor("manager");
    const ct = await staffActor("caretaker");
    const o = await assignOptions.as(mgr);
    expect(o.people.map((p) => p.id)).toContain(seed().staff.caretaker.membershipId);
    const t = await assignTask.as(mgr, { assigneeMembershipId: seed().staff.caretaker.membershipId, title: "Clean the pool filter", notes: "Backwash too", dueDate: addDays(today(), 1), dueTime: "11:00", photoRequired: true });
    expect(await recipientsOf(`task.assigned:${t.id}`)).toEqual([seed().staff.caretaker.membershipId]);

    const mine = await myTasks.as(ct);
    expect(mine.find((x) => x.id === t.id)).toMatchObject({ notes: "Backwash too", photoRequired: true, state: "ASSIGNED" });
    await expect(setTaskState.as(ct, t.id, "SUBMITTED")).rejects.toThrow(/needs a photo/);
    await expect(submitTask.as(ct, t.id, { note: "done" }, [], storage)).rejects.toThrow(/at least one photo/);
    await submitTask.as(ct, t.id, { note: "Filter cleaned" }, [photo(), photo()], storage);
    expect(await recipientsOf((await db().outboxEvent.findFirstOrThrow({ where: { dedupeKey: { startsWith: `task.submitted:${t.id}` } } })).dedupeKey!)).toEqual(expect.arrayContaining([seed().staff.manager.membershipId]));

    const q = await tasksToReview.as(mgr);
    const row = q.find((x) => x.id === t.id)!;
    expect(row.taskEvidences).toHaveLength(2);
    expect(row.submitNote).toBe("Filter cleaned");
    await expect(reviewTask.as(ct, t.id, { decision: "approve" })).rejects.toThrow(); // caretakers don't check
    await reviewTask.as(mgr, t.id, { decision: "approve" });
    expect((await db().task.findUniqueOrThrow({ where: { id: t.id }, select: { state: true, verifierMembershipId: true } }))).toMatchObject({ state: "APPROVED", verifierMembershipId: seed().staff.manager.membershipId });
  });

  it("sent back with a reason reopens it and tells the person; staff can't assign", async () => {
    const owner = await staffActor("owner");
    const ct = await staffActor("caretaker");
    const t = await assignTask.as(owner, { assigneeMembershipId: seed().staff.caretaker.membershipId, title: "Fix the gate latch", dueDate: today(), dueTime: "18:00", photoRequired: false });
    await submitTask.as(ct, t.id, {}, [], storage);
    await expect(reviewTask.as(owner, t.id, { decision: "reopen", note: "" })).rejects.toThrow(/still needs doing/);
    await reviewTask.as(owner, t.id, { decision: "reopen", note: "Still loose at the top" });
    const r = await db().task.findUniqueOrThrow({ where: { id: t.id }, select: { state: true, reviewNote: true, reopenCount: true } });
    expect(r).toMatchObject({ state: "REOPENED", reviewNote: "Still loose at the top", reopenCount: 1 });
    const ev = await db().outboxEvent.findFirstOrThrow({ where: { dedupeKey: { startsWith: `task.reopen:${t.id}` } } });
    expect(await recipientsOf(ev.dedupeKey!)).toEqual([seed().staff.caretaker.membershipId]);
    await expect(assignTask.as(ct, { assigneeMembershipId: seed().staff.kitchen.membershipId, title: "x y z", dueDate: today() })).rejects.toThrow();
    await expect(assignTask.as(owner, { assigneeMembershipId: seed().staff.caretaker.membershipId, title: "Too late", dueDate: addDays(today(), -1) })).rejects.toThrow(/past/);
  });
});

describe("week-by-week prices", () => {
  it("a week's +50% prices that villa's nights; other villas unchanged; removable", async () => {
    const owner = await staffActor("owner");
    const units = await db().unit.findMany({ where: { propertyId: seed().propertyId, slug: { in: ["papas-villa", "the-vanity"] } }, select: { id: true, slug: true } });
    const papa = units.find((u) => u.slug === "papas-villa")!.id;
    const vanity = units.find((u) => u.slug === "the-vanity")!.id;
    const from = mondayOf(addDays(today(), 70));
    const before = await weekPlanner.as(owner, papa, from, 2);
    const vanityBefore = await weekPlanner.as(owner, vanity, from, 2);
    const base = before.rows[0].weekdays!.min;

    await applyWeekChange.as(owner, { unitIds: [papa], mondays: [from], mode: "set", adjustType: "PERCENT", value: "50", minNights: 2 });
    const after = await weekPlanner.as(owner, papa, from, 2);
    expect(after.rows[0].change).toMatchObject({ adjustType: "PERCENT", adjustValue: 5000, minNights: 2 });
    expect(after.rows[0].weekdays!.min).toBeGreaterThan(base);
    expect(after.rows[1].change).toBeNull();
    expect((await weekPlanner.as(owner, vanity, from, 2)).rows[0]).toEqual(vanityBefore.rows[0]);

    await applyWeekChange.as(owner, { unitIds: [papa], mondays: [from], mode: "set", adjustType: "AMOUNT", value: "-500" });
    expect(await db().season.count({ where: { source: `week:${papa}:${from}` } })).toBe(1); // replaced, not duplicated
    await applyWeekChange.as(owner, { unitIds: [papa], mondays: [from], mode: "clear" });
    expect((await weekPlanner.as(owner, papa, from, 1)).rows[0].change).toBeNull();
    await expect(applyWeekChange.as(await staffActor("manager"), { unitIds: [papa], mondays: [from], mode: "set", value: "10" })).rejects.toThrow();
  });
});
