import { InvalidRequest } from "@/server/availability/engine";

/** Turn the database's own rule messages (RAISE ... in prisma/sql) into form errors. */
const RULES = [
  /a unit cannot be its own parent/,
  /a whole-property unit cannot have a parent/,
  /only a whole-property unit can contain other units/,
  /the whole-property unit already has its own bookings[^"\n]*/,
  /move its child units out before changing a whole-property unit's type/,
  /unit_capacity/,
];

export function friendlyDbError(err: unknown): never {
  const msg = String((err as Error)?.message ?? err);
  for (const r of RULES) {
    const m = msg.match(r);
    if (m) throw new InvalidRequest(m[0] === "unit_capacity" ? "Base occupancy must be between 1 and max guests." : m[0][0].toUpperCase() + m[0].slice(1) + ".");
  }
  if (/Unique constraint|unique constraint|P2002/.test(msg)) throw new InvalidRequest("That name or code is already used by another unit.");
  throw err;
}
