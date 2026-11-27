import "server-only";
import type { Db } from "@/lib/db/scoped";
import { zonedToInstant } from "@/lib/format/dates";
import type { BaseRole, Priority, TaskKind } from "@/generated/prisma/client";

/**
 * Tasks that follow a booking (library; the caller owns the transaction):
 *   room prep before arrival (caretaker), add-on setup (bonfire/decor → caretaker,
 *   barbecue/food → kitchen), deep clean after check-out (caretaker).
 * Re-run after any change: tasks for the old dates/add-ons are cancelled, new ones created.
 * Keys make it idempotent.
 */

type Want = { key: string; kind: TaskKind; title: string; dueAt: Date; unitId: string | null; role: BaseRole; priority: Priority };
const iso = (d: Date) => d.toISOString().slice(0, 10);
const minus = (hhmm: string, minutes: number) => {
  const [h, m] = hhmm.split(":").map(Number);
  const t = Math.max(0, h * 60 + m - minutes);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

export async function syncBookingTasks(db: Db, bookingId: string): Promise<{ created: number; cancelled: number }> {
  const b = await db.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: {
      id: true, code: true, status: true, organizationId: true, propertyId: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true,
      contact: { select: { firstName: true, lastName: true } },
      property: { select: { timezone: true, checkInTime: true, checkOutTime: true } },
      bookingUnits: { select: { unitId: true, unit: { select: { name: true, children: { select: { id: true, name: true } } } } } },
      quote: { select: { inputs: true } },
    },
  });
  const tz = b.property.timezone;
  const checkIn = iso(b.checkInDate);
  const checkOut = iso(b.checkOutDate);
  const guest = `${b.contact.firstName}${b.contact.lastName ? ` ${b.contact.lastName}` : ""}`;
  const party = b.adults + b.childAges.length;
  const want: Want[] = [];
  const live = ["CONFIRMED", "PRE_ARRIVAL", "CHECKED_IN", "CHECKED_OUT"].includes(b.status);
  if (live) {
    // Whole-property bookings prepare and clean each home inside it.
    const units = b.bookingUnits.flatMap((u) => (u.unit.children.length ? u.unit.children.map((c) => ({ id: c.id, name: c.name })) : [{ id: u.unitId, name: u.unit.name }]));
    for (const u of units) {
      if (b.status !== "CHECKED_IN" && b.status !== "CHECKED_OUT") {
        want.push({ key: `bk:${b.id}:prep:${u.id}:${checkIn}`, kind: "ROOM_PREP", title: `Prepare ${u.name} for ${guest}, ${party} guests (${b.code})`, dueAt: zonedToInstant(checkIn, minus(b.property.checkInTime, 120), tz), unitId: u.id, role: "HOUSEKEEPING", priority: "HIGH" });
      }
      want.push({ key: `bk:${b.id}:clean:${u.id}:${checkOut}`, kind: "TURNOVER_CLEAN", title: `Deep clean ${u.name} after ${b.code}`, dueAt: zonedToInstant(checkOut, minus(b.property.checkOutTime, -120), tz), unitId: u.id, role: "HOUSEKEEPING", priority: "NORMAL" });
    }
    const chosen = ((b.quote?.inputs ?? {}) as { input?: { addOns?: { addOnId: string; quantity: number }[] } }).input?.addOns ?? [];
    if (chosen.length && b.status !== "CHECKED_OUT") {
      const addOns = await db.addOn.findMany({ where: { id: { in: chosen.map((a) => a.addOnId) } }, select: { id: true, name: true, needsCaretaker: true, needsKitchen: true } });
      for (const a of addOns) {
        const qty = chosen.find((c) => c.addOnId === a.id)?.quantity ?? 1;
        const label = `${a.name}${qty > 1 ? ` × ${qty}` : ""} for ${guest} (${b.code})`;
        if (a.needsCaretaker) {
          const before = /decor|cake|surprise/i.test(a.name);
          want.push({ key: `bk:${b.id}:addon:${a.id}:${checkIn}`, kind: "ADDON_SETUP", title: `Set up ${label}`, dueAt: zonedToInstant(checkIn, before ? minus(b.property.checkInTime, 60) : "18:30", tz), unitId: b.bookingUnits[0]?.unitId ?? null, role: "HOUSEKEEPING", priority: "HIGH" });
        }
        if (a.needsKitchen) {
          want.push({ key: `bk:${b.id}:kitchen:${a.id}:${checkIn}`, kind: "ADDON_SETUP", title: `Prepare ${label}`, dueAt: zonedToInstant(checkIn, "19:00", tz), unitId: null, role: "KITCHEN", priority: "HIGH" });
        }
      }
    }
  }
  const keys = new Set(want.map((w) => w.key));
  const open = await db.task.findMany({ where: { bookingId: b.id, state: { notIn: ["APPROVED", "CANCELLED", "SUBMITTED"] } }, select: { id: true, occurrenceKey: true } });
  const stale = open.filter((t) => !t.occurrenceKey || !keys.has(t.occurrenceKey)).map((t) => t.id);
  if (stale.length) await db.task.updateMany({ where: { id: { in: stale } }, data: { state: "CANCELLED" } });
  // A key that was cancelled earlier (dates moved back) comes back to life.
  if (keys.size) await db.task.updateMany({ where: { propertyId: b.propertyId, occurrenceKey: { in: [...keys] }, state: "CANCELLED" }, data: { state: "SCHEDULED" } });
  const created = want.length
    ? (await db.task.createMany({
        data: want.map((w) => ({
          organizationId: b.organizationId, propertyId: b.propertyId, bookingId: b.id, kind: w.kind, title: w.title, priority: w.priority, unitId: w.unitId,
          assigneeRole: w.role, originalDueAt: w.dueAt, dueAt: w.dueAt, occurrenceKey: w.key,
        })),
        skipDuplicates: true,
      })).count
    : 0;
  return { created, cancelled: stale.length };
}
