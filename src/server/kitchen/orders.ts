import "server-only";
import { defineOp } from "@/lib/access/op";

/** Live à-la-carte queue. No prices: the kitchen role can't select money columns. */
export const kitchenQueue = defineOp({ perm: "kitchen.work" }, async ({ db }) =>
  db.kitchenOrder.findMany({
    where: { status: { in: ["REQUESTED", "ACCEPTED", "PREPARING"] } },
    select: {
      id: true, status: true, notes: true, createdAt: true,
      booking: { select: { code: true } },
      kitchenOrderItems: { select: { quantity: true, notes: true, menuItem: { select: { name: true, diet: true } } } },
    },
    orderBy: { createdAt: "asc" },
  }),
);

export const stockOnHand = defineOp({ perm: "stock.work" }, async ({ db }) =>
  db.stockItem.findMany({ where: { isActive: true }, select: { id: true, name: true, category: true, baseUnit: true }, orderBy: { name: "asc" } }),
);
