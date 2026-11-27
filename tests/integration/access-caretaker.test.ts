/**
 * Caretaker cannot read P&L. Books are admin-only (A4); the manager can't either.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { StaffActor } from "@/lib/access/actor";
import { AccessDenied } from "@/lib/access/errors";
import { runAs } from "@/lib/db/scoped";
import { profitAndLoss } from "@/server/books/reports";
import { addDays, todayLocal } from "@/lib/format/dates";
import { ownerOverview } from "@/server/admin/overview";
import { todayBoard } from "@/server/caretaker/today";
import { db, staffActor } from "../support/actors";

let caretaker: StaffActor, manager: StaffActor, owner: StaffActor;
const as = <T,>(a: StaffActor, fn: Parameters<typeof runAs<T>>[1]) => runAs({ userId: a.userId, dbRole: a.dbRole }, fn);

beforeAll(async () => {
  [caretaker, manager, owner] = await Promise.all([staffActor("caretaker"), staffActor("manager"), staffActor("owner")]);
});

describe("caretaker cannot read P&L", () => {
  it("guard: P&L and the owner overview are refused", async () => {
    await expect(profitAndLoss.as(caretaker)).rejects.toBeInstanceOf(AccessDenied);
    await expect(ownerOverview.as(caretaker)).rejects.toBeInstanceOf(AccessDenied);
  });

  it("database: the P&L view and the journal are refused", async () => {
    await expect(as(caretaker, (d) => d.$queryRaw`SELECT * FROM app.v_pnl_cash_monthly`)).rejects.toThrow(/permission denied/);
    await expect(as(caretaker, (d) => d.journalLine.findMany({ take: 1 }))).rejects.toThrow(/permission denied/);
    await expect(as(caretaker, (d) => d.journalEntry.count())).rejects.toThrow(/permission denied/);
  });

  it("database: of the chart of accounts, the caretaker sees only the cash they hold", async () => {
    const accounts = await as(caretaker, (d) => d.ledgerAccount.findMany({ select: { code: true, name: true } }));
    expect(accounts).toEqual([{ code: "1011", name: "Cash at property" }]);
  });

  it("the manager can't read the P&L; their statements show money accounts only, never income or expense lines", async () => {
    await expect(profitAndLoss.as(manager)).rejects.toBeInstanceOf(AccessDenied);
    const lines = await as(manager, (d) => d.journalLine.findMany({ select: { account: { select: { type: true } } } }));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((l) => l.account.type === "ASSET" || l.account.type === "LIABILITY")).toBe(true);
  });

  it("control: the owner can, and the numbers are real", async () => {
    const today = todayLocal();
    const r = await profitAndLoss.as(owner, { kind: "custom", from: addDays(today, -365), to: today, compare: "none" });
    expect(r.revenue).toBeGreaterThan(0);
    expect(r.lines.some((l) => l.kind === "account" && l.section === "revenue")).toBe(true);
  });

  it("control: the caretaker still does their job (today board, amount to collect)", async () => {
    const board = await todayBoard.as(caretaker);
    expect(board.inHouse.length).toBeGreaterThan(0);
    const inHouse = board.inHouse[0];
    const folio = await as(caretaker, (d) =>
      d.folio.findMany({ where: { booking: { code: inHouse.code } }, select: { kind: true, folioLines: { select: { amountPaise: true } } } }),
    );
    expect(folio.length).toBeGreaterThan(0);
  });

  it("database: the caretaker only sees guest contacts for arrivals and in-house stays", async () => {
    const visible = await as(caretaker, (d) => d.contact.findMany({ select: { id: true } }));
    const total = await db().contact.count();
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.length).toBeLessThan(total);
  });
});
