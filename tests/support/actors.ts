import { inject } from "vitest";
import { loadActor, type GuestActor, type StaffActor } from "@/lib/access/actor";
import { systemPrisma } from "@/lib/db/client";

export const seed = () => inject("seed");
export const db = () => systemPrisma();

export async function staffActor(role: "owner" | "manager" | "caretaker" | "kitchen"): Promise<StaffActor> {
  const a = await loadActor(db(), seed().staff[role].userId);
  if (a.kind !== "staff") throw new Error(`seed ${role} is not staff`);
  return a;
}

/** Two different guests who each have at least one booking. */
export async function twoGuests(): Promise<{ a: GuestActor; b: GuestActor; aBookings: string[]; bBookings: string[] }> {
  const contacts = await db().contact.findMany({
    where: { authUserId: { not: null }, bookings: { some: {} } },
    select: { id: true, authUserId: true, bookings: { select: { id: true } } },
    orderBy: { firstName: "asc" },
  });
  const [ca, cb] = contacts;
  const a = await loadActor(db(), ca.authUserId!);
  const b = await loadActor(db(), cb.authUserId!);
  if (a.kind !== "guest" || b.kind !== "guest") throw new Error("seed guests missing");
  return { a, b, aBookings: ca.bookings.map((x) => x.id), bBookings: cb.bookings.map((x) => x.id) };
}
