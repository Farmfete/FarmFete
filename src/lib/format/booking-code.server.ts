import type { Db } from "@/lib/db/scoped";
import { yymm as toYymm } from "./dates";
import { bookingSequenceKey, formatBookingCode } from "./booking-code";

/**
 * Allocates the next booking code atomically. The upsert takes a row lock on the counter,
 * so concurrent bookings in the same month always get distinct, gap-free numbers.
 */
export async function nextBookingCode(
  db: Pick<Db, "$queryRaw">,
  args: { organizationId: string; propertyId: string; at?: Date; prefix?: string; tz?: string },
): Promise<string> {
  const prefix = args.prefix ?? "FF";
  const ym = toYymm(args.at ?? new Date(), args.tz);
  const key = bookingSequenceKey(args.propertyId, ym);
  const rows = await db.$queryRaw<{ seq: number }[]>`
    INSERT INTO "NumberSequence" ("id", "organizationId", "propertyId", "key", "prefix", "nextValue", "createdAt", "updatedAt")
    VALUES (gen_random_uuid(), ${args.organizationId}::uuid, ${args.propertyId}::uuid, ${key}, ${prefix}, 2, now(), now())
    ON CONFLICT ("organizationId", "key")
    DO UPDATE SET "nextValue" = "NumberSequence"."nextValue" + 1, "updatedAt" = now()
    RETURNING ("nextValue" - 1)::int AS seq`;
  return formatBookingCode(prefix, ym, rows[0].seq);
}
