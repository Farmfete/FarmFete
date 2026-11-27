/**
 * Caretaker money and rooms (ADR-0014): a spend from the cash box waits for the manager, then
 * reaches the P&L; the daily count accounts for pending spends and handovers; handing cash to
 * the manager moves it in the books only when the manager confirms; room readiness reports.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheTag: () => {}, cacheLife: () => {}, updateTag: () => {}, revalidateTag: () => {}, revalidatePath: () => {} }));

import { randomUUID } from "node:crypto";
import { memoryStorage } from "@/server/storage";
import { boxExpected, cashBox, confirmHandover, handOver, mySpends, reviewQueue, spendOptions, submitSpend } from "@/server/caretaker/money";
import { reportReadiness, resolveRoomReport, roomsReadiness } from "@/server/caretaker/rooms";
import { approveExpense, rejectExpense } from "@/server/books/accounts";
import { db, seed, staffActor } from "../support/actors";

const storage = memoryStorage();
const photo = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 9, 8, 7, Math.floor(Math.random() * 255)])], "bill.jpg", { type: "image/jpeg" });
const box = async () => db().ledgerAccount.findFirstOrThrow({ where: { custodianMembershipId: seed().staff.caretaker.membershipId, subtype: "CASH" }, select: { id: true } });
const jl = async (accountId: string) => {
  const s = await db().journalLine.aggregate({ where: { accountId }, _sum: { debitPaise: true, creditPaise: true } });
  return (s._sum.debitPaise ?? 0) - (s._sum.creditPaise ?? 0);
};

describe("caretaker spends", () => {
  it("a spend from the cash box waits, lowers what the box should hold, and reaches the books when approved", async () => {
    const ct = await staffActor("caretaker");
    const mgr = await staffActor("manager");
    const o = await spendOptions.as(ct);
    expect(o.hasBox).toBe(true);
    const cat = o.categories[0];
    const b = await box();
    // make sure the box holds enough
    const before = await boxExpected(db(), b.id);
    expect(before.expected).toBeGreaterThan(50_000);

    const r = await submitSpend.as(ct, { categoryAccountId: cat.id, description: "Gas cylinder", amountPaise: 50_000, paidFrom: "CASH_BOX", vendor: "Indane", requestKey: randomUUID() }, photo(), storage);
    const again = await submitSpend.as(ct, { categoryAccountId: cat.id, description: "Gas cylinder", amountPaise: 50_000, paidFrom: "CASH_BOX", vendor: "Indane", requestKey: (await db().expense.findUniqueOrThrow({ where: { id: r.id }, select: { requestKey: true } })).requestKey! }, photo(), storage);
    expect(again.duplicate).toBe(true);

    const pending = await boxExpected(db(), b.id);
    expect(pending.expected).toBe(before.expected - 50_000);
    expect((await mySpends.as(ct)).find((s) => s.id === r.id)).toMatchObject({ status: "SUBMITTED", categoryAccount: { name: cat.name } });

    const q = await reviewQueue.as(mgr);
    expect(q.spends.some((s) => s.id === r.id)).toBe(true);

    const postedBefore = await jl(b.id);
    await approveExpense.as(mgr, r.id);
    const e = await db().expense.findUniqueOrThrow({ where: { id: r.id }, select: { status: true, journalEntryId: true } });
    expect(e.status).toBe("PAID");
    expect(await jl(b.id)).toBe(postedBefore - 50_000);
    const lines = await db().journalLine.findMany({ where: { journalEntryId: e.journalEntryId! }, select: { accountId: true, debitPaise: true } });
    expect(lines.find((l) => l.accountId === cat.id)?.debitPaise).toBe(50_000);
    // what the box should hold is unchanged by the approval (it was already counted out)
    expect((await boxExpected(db(), b.id)).expected).toBe(pending.expected);
  });

  it("can't spend more than the box holds, needs a bill or a reason, and a rejected spend goes back in", async () => {
    const ct = await staffActor("caretaker");
    const mgr = await staffActor("manager");
    const { categories } = await spendOptions.as(ct);
    const b = await box();
    const have = (await boxExpected(db(), b.id)).expected;
    await expect(submitSpend.as(ct, { categoryAccountId: categories[0].id, description: "Too much", amountPaise: have + 100, paidFrom: "CASH_BOX", requestKey: randomUUID() }, photo(), storage)).rejects.toThrow(/cash box has/);
    await expect(submitSpend.as(ct, { categoryAccountId: categories[0].id, description: "No bill", amountPaise: 1000, paidFrom: "MY_MONEY", requestKey: randomUUID() }, null, storage)).rejects.toThrow(/photo of the bill/);
    const r = await submitSpend.as(ct, { categoryAccountId: categories[0].id, description: "Snacks", amountPaise: 2000, paidFrom: "CASH_BOX", noBillReason: "Street vendor", requestKey: randomUUID() }, null, storage);
    expect((await boxExpected(db(), b.id)).expected).toBe(have - 2000);
    await rejectExpense.as(mgr, r.id, "Not a farm expense");
    expect((await boxExpected(db(), b.id)).expected).toBe(have);
  });

  it("kitchen staff can't use the caretaker's cash box", async () => {
    const k = await staffActor("kitchen");
    const o = await spendOptions.as(k);
    expect(o.hasBox).toBe(false);
    await expect(submitSpend.as(k, { categoryAccountId: o.categories[0].id, description: "Veg", amountPaise: 1000, paidFrom: "CASH_BOX", requestKey: randomUUID() }, photo(), storage)).rejects.toThrow(/cash box/);
  });
});

describe("cash handover", () => {
  it("moves cash in the books only when the receiver confirms; the giver can't confirm", async () => {
    const ct = await staffActor("caretaker");
    const mgr = await staffActor("manager");
    const owner = await staffActor("owner");
    const b = await box();
    const view = await cashBox.as(ct);
    const to = view.receivers.find((r) => r.name === "Cash with manager") ?? view.receivers[0];
    const toPosted = await jl(to.id);
    const fromPosted = await jl(b.id);
    const have = (await boxExpected(db(), b.id)).expected;
    const h = await handOver.as(ct, { toAccountId: to.id, amountPaise: 10_000, requestKey: randomUUID(), note: "Evening" });
    expect((await boxExpected(db(), b.id)).expected).toBe(have - 10_000);
    expect(await jl(b.id)).toBe(fromPosted); // not yet in the books
    await expect(handOver.as(ct, { toAccountId: to.id, amountPaise: have * 10, requestKey: randomUUID() })).rejects.toThrow(/can't hand over more/);
    await expect(confirmHandover.as(ct, h.id, true)).rejects.toThrow();

    const confirmer = to.name === "Cash with manager" ? mgr : owner;
    expect((await reviewQueue.as(confirmer)).handovers.find((x) => x.id === h.id)?.canConfirm).toBe(true);
    await confirmHandover.as(confirmer, h.id, true);
    expect(await jl(b.id)).toBe(fromPosted - 10_000);
    expect(await jl(to.id)).toBe(toPosted + 10_000);
    expect((await boxExpected(db(), b.id)).expected).toBe(have - 10_000);
    await expect(confirmHandover.as(confirmer, h.id, true)).rejects.toThrow(/already settled/);
  });
});

describe("room readiness", () => {
  it("not ready needs a note, alerts the manager and shows with photos; ready again closes it", async () => {
    const ct = await staffActor("caretaker");
    const mgr = await staffActor("manager");
    const homes = await roomsReadiness.as(ct);
    const u = homes[0];
    await expect(reportReadiness.as(ct, u.id, { status: "MAINTENANCE_BLOCKED", note: "" }, [], storage)).rejects.toThrow(/Write what isn't ready/);
    const r = await reportReadiness.as(ct, u.id, { status: "MAINTENANCE_BLOCKED", note: "AC not cooling in bedroom 2" }, [photo()], storage);
    expect((await db().unit.findUniqueOrThrow({ where: { id: u.id }, select: { readiness: true } })).readiness).toBe("MAINTENANCE_BLOCKED");
    const open = (await roomsReadiness.as(mgr)).find((x) => x.id === u.id)!.open;
    expect(open[0]).toMatchObject({ id: r.id, note: "AC not cooling in bedroom 2" });
    expect(open[0].mediaIds).toHaveLength(1);
    const alert = await db().outboxEvent.findFirst({ where: { type: "staff.alert", dedupeKey: `room:${r.id}` }, select: { data: true } });
    expect((alert?.data as { roles: string[] }).roles).toContain("MANAGER");
    await expect(resolveRoomReport.as(ct, r.id)).rejects.toThrow(); // caretaker can't close a report
    await resolveRoomReport.as(mgr, r.id);
    expect((await db().unit.findUniqueOrThrow({ where: { id: u.id }, select: { readiness: true } })).readiness).toBe("READY");
    expect((await roomsReadiness.as(mgr)).find((x) => x.id === u.id)!.open).toHaveLength(0);
  });
});
