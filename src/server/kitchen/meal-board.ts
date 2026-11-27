import "server-only";
import { defineOp } from "@/lib/access/op";
import { addDays, todayLocal } from "@/lib/format/dates";

/**
 * Kitchen meal board: who eats what, when (E-S08). Selects explicit columns only: the
 * kitchen's Postgres role has no SELECT on any money column, so a careless `select *`
 * here would fail loudly rather than leak amounts.
 */
export const mealBoard = defineOp({ perm: "kitchen.read" }, async ({ db }, from?: string, days: number = 2) => {
  const start = from ?? todayLocal();
  const services = await db.mealService.findMany({
    where: { date: { gte: new Date(`${start}T00:00:00Z`), lt: new Date(`${addDays(start, days)}T00:00:00Z`) }, status: { not: "CANCELLED" } },
    select: {
      id: true, date: true, mealType: true, population: true, plannedAdults: true, plannedChildren: true,
      dietCounts: true, allergyNotes: true, status: true,
      booking: {
        select: {
          code: true, status: true,
          bookingGuests: { select: { fullName: true, diet: true, allergyNotes: true, age: true } },
          bookingUnits: { select: { unit: { select: { name: true } } } },
        },
      },
    },
    orderBy: [{ date: "asc" }, { mealType: "asc" }],
  });
  return services.map((s) => ({
    id: s.id,
    date: s.date.toISOString().slice(0, 10),
    meal: s.mealType,
    population: s.population,
    adults: s.plannedAdults,
    children: s.plannedChildren,
    diets: s.dietCounts as Record<string, number>,
    allergies: [s.allergyNotes, ...(s.booking?.bookingGuests.map((g) => g.allergyNotes) ?? [])].filter(Boolean) as string[],
    bookingCode: s.booking?.code ?? null,
    stay: s.booking?.bookingUnits.map((p) => p.unit.name).join(", ") ?? null,
    status: s.status,
  }));
});
