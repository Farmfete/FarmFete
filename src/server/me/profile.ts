import "server-only";
import { defineOp } from "@/lib/access/op";
import { AccessDenied } from "@/lib/access/errors";

export const myProfile = defineOp({ perm: "people.self" }, async ({ db, actor }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  const m = await db.membership.findUniqueOrThrow({
    where: { id: actor.membershipId },
    select: {
      displayName: true, preferredLanguage: true, status: true,
      role: { select: { name: true } },
      membershipProperties: { select: { property: { select: { name: true } } } },
    },
  });
  const myExpenses = await db.expense.findMany({
    where: { spentByMembershipId: actor.membershipId },
    select: { id: true, description: true, status: true, incurredAt: true },
    orderBy: { incurredAt: "desc" },
    take: 10,
  });
  return { ...m, myExpenses };
});

/** My cash custody: the cash account(s) I hold and receipts I entered (amounts are mine to see). */
export const myCash = defineOp({ perm: "cash.own" }, async ({ db, actor }) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  const accounts = await db.ledgerAccount.findMany({ where: { custodianMembershipId: actor.membershipId }, select: { id: true, code: true, name: true } });
  const receipts = await db.receipt.findMany({
      where: { enteredByMembershipId: actor.membershipId },
      select: { id: true, method: true, amountPaise: true, receivedAt: true, status: true, receiptNumber: true },
      orderBy: { receivedAt: "desc" },
      take: 20,
    });
  return { accounts, receipts };
});
