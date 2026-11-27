/**
 * Kitchen cannot read amounts.
 * Layer 1: the guard refuses money operations for the kitchen role.
 * Layer 2: the database itself refuses: ff_kitchen has no SELECT on any money column.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { StaffActor } from "@/lib/access/actor";
import { AccessDenied } from "@/lib/access/errors";
import { runAs } from "@/lib/db/scoped";
import { profitAndLoss } from "@/server/books/reports";
import { mealBoard } from "@/server/kitchen/meal-board";
import { myBooking } from "@/server/guest/bookings";
import { db, staffActor } from "../support/actors";

let kitchen: StaffActor;
const asKitchen = <T,>(fn: Parameters<typeof runAs<T>>[1]) => runAs({ userId: kitchen.userId, dbRole: kitchen.dbRole }, fn);

beforeAll(async () => {
  kitchen = await staffActor("kitchen");
});

describe("kitchen cannot read amounts", () => {
  it("guard: refuses money operations (P&L, guest bills)", async () => {
    await expect(profitAndLoss.as(kitchen)).rejects.toBeInstanceOf(AccessDenied);
    await expect(myBooking.as(kitchen, "FF-0000-001")).rejects.toBeInstanceOf(AccessDenied);
  });

  it("database: no money column anywhere is selectable by ff_kitchen", async () => {
    const grants = await db().$queryRaw<{ table_name: string; column_name: string }[]>`
      SELECT table_name, column_name FROM information_schema.column_privileges
       WHERE grantee = 'ff_kitchen' AND privilege_type = 'SELECT' AND column_name ~ 'Paise(Milli)?$'`;
    expect(grants).toEqual([]);
    // ...and it can't reach them through a table-level grant either
    const tableGrants = await db().$queryRaw<{ table_name: string }[]>`
      SELECT DISTINCT tp.table_name FROM information_schema.table_privileges tp
        JOIN information_schema.columns c ON c.table_name = tp.table_name AND c.table_schema = tp.table_schema
       WHERE tp.grantee = 'ff_kitchen' AND tp.privilege_type = 'SELECT' AND c.column_name ~ 'Paise(Milli)?$'`;
    expect(tableGrants).toEqual([]);
  });

  it("database: direct reads of guest bills, receipts and ledger are refused", async () => {
    await expect(asKitchen((d) => d.folioLine.findMany({ take: 1 }))).rejects.toThrow(/permission denied/);
    await expect(asKitchen((d) => d.receipt.findMany({ take: 1 }))).rejects.toThrow(/permission denied/);
    await expect(asKitchen((d) => d.journalLine.findMany({ take: 1 }))).rejects.toThrow(/permission denied/);
    await expect(asKitchen((d) => d.quote.findMany({ take: 1 }))).rejects.toThrow(/permission denied/);
  });

  it("database: amount columns on tables the kitchen DOES use are refused", async () => {
    await expect(asKitchen((d) => d.$queryRaw`SELECT "totalPaise" FROM "KitchenOrder"`)).rejects.toThrow(/permission denied/);
    await expect(asKitchen((d) => d.$queryRaw`SELECT "pricePaise" FROM "MenuItem"`)).rejects.toThrow(/permission denied/);
    await expect(asKitchen((d) => d.$queryRaw`SELECT "amountPaise" FROM "Expense"`)).rejects.toThrow(/permission denied/);
    // a careless `select *`-style Prisma query fails loudly instead of leaking
    await expect(asKitchen((d) => d.kitchenOrder.findMany())).rejects.toThrow(/permission denied/);
  });

  it("database: the same tables without amounts are readable (the restriction is precise)", async () => {
    const orders = await asKitchen((d) => d.kitchenOrder.findMany({ select: { id: true, status: true } }));
    expect(Array.isArray(orders)).toBe(true);
    const own = await asKitchen((d) => d.expense.findMany({ select: { id: true, description: true, status: true } }));
    expect(Array.isArray(own)).toBe(true);
  });

  it("meal board works for the kitchen and contains no amounts", async () => {
    const from = (await db().mealService.findFirstOrThrow({ where: { status: { not: "CANCELLED" } }, orderBy: { date: "desc" }, select: { date: true } })).date;
    const start = new Date(from.getTime() - 3 * 86_400_000).toISOString().slice(0, 10);
    const board = await mealBoard.as(kitchen, start, 4);
    expect(board.length).toBeGreaterThan(0);
    expect(JSON.stringify(board)).not.toMatch(/Paise|amount|price|total/i);
  });
});
