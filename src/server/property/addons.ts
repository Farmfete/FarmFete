import "server-only";
import { z } from "zod";
import { defineOp } from "@/lib/access/op";
import { AccessDenied, NotFound } from "@/lib/access/errors";
import { audit } from "@/lib/audit";
import { rupeesToPaise } from "@/lib/format/money";
import { currentPropertyId } from "@/server/availability/ops";

export const addOnList = defineOp({ perm: "pricing.read" }, async ({ db }) =>
  db.addOn.findMany({
    select: { id: true, name: true, description: true, priceType: true, pricePaise: true, needsKitchen: true, needsCaretaker: true, mealType: true, isActive: true, sellOnline: true },
    orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
  }),
);

export const AddOnInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).optional(),
  priceType: z.enum(["PER_BOOKING", "PER_PERSON", "PER_NIGHT"]),
  price: z.union([z.string(), z.number()]).transform((v, ctx) => {
    try {
      const p = rupeesToPaise(v);
      if (p < 0) throw new RangeError();
      return p;
    } catch {
      ctx.addIssue({ code: "custom", message: "Enter a price in rupees, e.g. 1500 or 1499.50" });
      return z.NEVER;
    }
  }),
  needsKitchen: z.coerce.boolean().default(false),
  needsCaretaker: z.coerce.boolean().default(false),
  /** An add-on that is a meal (BBQ): planned on the kitchen's meal board. */
  mealType: z.enum(["", "BREAKFAST", "LUNCH", "SNACKS", "DINNER", "BBQ"]).optional().transform((v) => (v ? v : null)),
  isActive: z.coerce.boolean().default(true),
  sellOnline: z.coerce.boolean().default(true),
});

export const saveAddOn = defineOp({ perm: "property.manage" }, async ({ db, actor }, raw: z.input<typeof AddOnInput>) => {
  if (actor.kind !== "staff") throw new AccessDenied();
  const input = AddOnInput.parse(raw);
  const propertyId = await currentPropertyId(db);
  const data = {
    name: input.name, description: input.description || null, priceType: input.priceType, pricePaise: input.price,
    needsKitchen: input.needsKitchen || !!input.mealType, needsCaretaker: input.needsCaretaker, mealType: input.mealType ?? null, isActive: input.isActive, sellOnline: input.sellOnline,
  };
  if (input.id) {
    const before = await db.addOn.findUnique({ where: { id: input.id } });
    if (!before) throw new NotFound("Add-on not found");
    await db.addOn.update({ where: { id: input.id }, data, select: { id: true } });
    await audit(db, actor, { action: "addon.update", entityType: "AddOn", entityId: input.id, propertyId, before, after: data });
    return { id: input.id };
  }
  const created = await db.addOn.create({
    data: { organizationId: actor.organizationId, propertyId, ...data, taxCategory: "OTHER_SERVICE" },
    select: { id: true },
  });
  await audit(db, actor, { action: "addon.create", entityType: "AddOn", entityId: created.id, propertyId, after: data });
  return created;
});
