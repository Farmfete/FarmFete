/**
 * iCal export (per unit, and per channel connector) and import from OTAs (B8).
 * Part of the availability engine: imports become CHANNEL claims through claimUnits(),
 * so they obey the same double-booking constraint as everything else.
 */
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import type { Db } from "@/lib/db/scoped";
import { claimIsLive } from "@/lib/availability/states";
import { addDays, localDate, todayLocal } from "@/lib/format/dates";
import { parseIcal, serializeIcal, type IcalEvent } from "@/lib/ical";
import { claimDateRange, claimUnits, leafUnitIds, loadProperty, Unavailable, releaseReservationClaims } from "./engine";

export const newFeedToken = () => randomBytes(24).toString("base64url");

// ───────────────────────────── export ─────────────────────────────

/**
 * Busy dates for a feed token. Unit tokens include everything that makes the unit busy.
 * Connector tokens (one per OTA listing) leave out that OTA's own imported reservations,
 * so a channel never sees its own bookings echoed back as blocks.
 */
export async function exportFeed(db: Db, token: string, now = new Date()): Promise<string | null> {
  const unit = await db.unit.findUnique({ where: { icalExportToken: token }, select: { id: true, name: true, propertyId: true } });
  const connector = unit
    ? null
    : await db.channelConnector.findUnique({ where: { exportToken: token }, select: { id: true, isActive: true, unit: { select: { id: true, name: true, propertyId: true } } } });
  const target = unit ?? (connector?.isActive ? connector.unit : null);
  if (!target) return null;
  const p = await loadProperty(db, target.propertyId);
  const leaves = (await leafUnitIds(db, [target.id])).get(target.id)!;
  const from = new Date(now.getTime() - 30 * 86_400_000);
  const claims = await db.resourceClaim.findMany({
    where: { unitId: { in: leaves }, active: true, endAt: { gt: from } },
    select: {
      startAt: true, endAt: true, active: true, holdExpiresAt: true, kind: true,
      bookingUnit: { select: { bookingId: true } }, blockId: true,
      channelReservation: { select: { id: true, connectorId: true } },
    },
    orderBy: { startAt: "asc" },
  });
  const seen = new Set<string>();
  const events = [];
  for (const c of claims) {
    if (!claimIsLive(c, now)) continue;
    if (connector && c.channelReservation?.connectorId === connector.id) continue;
    const source = c.bookingUnit?.bookingId ?? c.blockId ?? c.channelReservation?.id ?? `${c.startAt.getTime()}`;
    const { startDate, endDate } = claimDateRange(c, p.timezone);
    const key = `${source}:${startDate}`;
    if (seen.has(key)) continue; // a whole-property claim appears once per child; export it once
    seen.add(key);
    events.push({ uid: `${source}-${startDate}@farmfete`, startDate, endDate, summary: "Not available" });
  }
  return serializeIcal({ name: `FarmFete — ${target.name}`, events, now });
}

// ───────────────────────────── import ─────────────────────────────

export type Fetcher = (url: string) => Promise<string>;

const MAX_BYTES = 2_000_000;

/** Only public https URLs: blocks SSRF to localhost / private networks. */
export function assertSafeFeedUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new Error("That isn't a valid URL");
  }
  if (u.protocol !== "https:") throw new Error("Calendar links must start with https://");
  const h = u.hostname.toLowerCase();
  if (
    h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") ||
    /^(127|10|0)\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    /^169\.254\./.test(h) || h.includes(":") || /^\d+$/.test(h)
  ) {
    throw new Error("Calendar links must point to a public website");
  }
  return u;
}

export const httpFetcher: Fetcher = async (url) => {
  const u = assertSafeFeedUrl(url);
  const res = await fetch(u, { redirect: "follow", signal: AbortSignal.timeout(15_000), headers: { "user-agent": "FarmFete-Calendar-Sync/1.0" } });
  if (!res.ok) throw new Error(`Feed returned HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error("Feed is too large");
  return text;
};

function eventDates(e: IcalEvent, tz: string): { checkIn: string; checkOut: string } | null {
  const d = (v: IcalEvent["start"]) => ("date" in v ? v.date : localDate(new Date(v.instant.endsWith("Z") ? v.instant : `${v.instant}+05:30`), tz));
  const checkIn = d(e.start);
  let checkOut = d(e.end);
  if (checkOut <= checkIn) checkOut = addDays(checkIn, 1);
  return { checkIn, checkOut };
}

export type SyncResult = { connectorId: string; imported: number; updated: number; cancelled: number; conflicts: number; error?: string };

/**
 * Pulls one OTA feed. Each event is upserted by (connector, UID) in its own transaction:
 * new/changed events claim the unit as `CHANNEL` (shown as blocked, with source); events
 * that collide with an existing booking are marked CONFLICT for the owner instead of being
 * dropped; events that vanish from the feed are cancelled and their dates released.
 */
export async function syncConnector(client: PrismaClient, connectorId: string, fetchText: Fetcher = httpFetcher, now = new Date()): Promise<SyncResult> {
  const conn = await client.channelConnector.findUniqueOrThrow({
    where: { id: connectorId },
    select: { id: true, organizationId: true, propertyId: true, unitId: true, channel: true, importUrl: true, isActive: true },
  });
  const result: SyncResult = { connectorId, imported: 0, updated: 0, cancelled: 0, conflicts: 0 };
  if (!conn.isActive || !conn.importUrl) return result;
  await client.channelConnector.update({ where: { id: conn.id }, data: { lastFetchAt: now } });
  let events: IcalEvent[];
  try {
    events = parseIcal(await fetchText(conn.importUrl));
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
    await client.channelConnector.update({ where: { id: conn.id }, data: { lastError: result.error } });
    return result;
  }
  const p = await loadProperty(client, conn.propertyId);
  const today = todayLocal(p.timezone, now);
  const seenUids = new Set<string>();

  for (const e of events) {
    const dates = eventDates(e, p.timezone);
    if (!dates || dates.checkOut <= today) continue; // past stays don't affect availability
    seenUids.add(e.uid);
    const startAt = new Date(`${dates.checkIn}T00:00:00Z`);
    const endAt = new Date(`${dates.checkOut}T00:00:00Z`);
    await client.$transaction(async (tx) => {
      const existing = await tx.channelReservation.findUnique({
        where: { connectorId_externalId: { connectorId: conn.id, externalId: e.uid } },
        select: { id: true, startAt: true, endAt: true, status: true },
      });
      if (e.cancelled) {
        if (existing && existing.status !== "CANCELLED") {
          await releaseReservation(tx, existing.id, now);
          await tx.channelReservation.update({ where: { id: existing.id }, data: { status: "CANCELLED", lastSeenAt: now } });
          result.cancelled++;
        }
        return;
      }
      const unchanged = existing && existing.startAt.getTime() === startAt.getTime() && existing.endAt.getTime() === endAt.getTime() && existing.status !== "CANCELLED";
      if (unchanged && existing.status !== "CONFLICT") {
        await tx.channelReservation.update({ where: { id: existing.id }, data: { lastSeenAt: now, guestName: null } });
        return;
      }
      const res = existing
        ? await tx.channelReservation.update({ where: { id: existing.id }, data: { startAt, endAt, lastSeenAt: now, status: "PENDING_APPROVAL", raw: { summary: e.summary ?? null } }, select: { id: true } })
        : await tx.channelReservation.create({
            data: {
              organizationId: conn.organizationId, propertyId: conn.propertyId, connectorId: conn.id, channel: conn.channel,
              externalId: e.uid, startAt, endAt, status: "PENDING_APPROVAL", lastSeenAt: now, raw: { summary: e.summary ?? null },
            },
            select: { id: true },
          });
      if (existing) await releaseReservation(tx, existing.id, now);
      try {
        await tx.$executeRaw`SAVEPOINT claim_attempt`;
        await claimUnits(tx, { propertyId: conn.propertyId, unitId: conn.unitId, window: dates, kind: "CHANNEL", channelReservationId: res.id, now });
        await tx.$executeRaw`RELEASE SAVEPOINT claim_attempt`;
        if (existing) result.updated++;
        else result.imported++;
      } catch (err) {
        if (!(err instanceof Unavailable)) throw err;
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT claim_attempt`;
        await tx.channelReservation.update({ where: { id: res.id }, data: { status: "CONFLICT" } });
        result.conflicts++;
      }
    });
  }

  // Reservations no longer in the feed (and still in the future) were cancelled on the OTA.
  const gone = await client.channelReservation.findMany({
    where: { connectorId: conn.id, status: { in: ["RECEIVED", "PENDING_APPROVAL", "APPROVED", "CONFLICT"] }, endAt: { gt: new Date(`${today}T00:00:00Z`) } },
    select: { id: true, externalId: true },
  });
  for (const r of gone.filter((g) => !seenUids.has(g.externalId))) {
    await client.$transaction(async (tx) => {
      await releaseReservation(tx, r.id, now);
      await tx.channelReservation.update({ where: { id: r.id }, data: { status: "CANCELLED" } });
    });
    result.cancelled++;
  }
  await client.channelConnector.update({
    where: { id: conn.id },
    data: { lastSuccessAt: now, lastError: null, lastImportCount: events.length },
  });
  return result;
}

const releaseReservation = (tx: Db, reservationId: string, now: Date) => releaseReservationClaims(tx, { reservationId, now });

/** Sync every active connector (the 15-minute job). One failing feed never stops the rest. */
export async function syncAllConnectors(client: PrismaClient, fetchText: Fetcher = httpFetcher, now = new Date()): Promise<SyncResult[]> {
  const conns = await client.channelConnector.findMany({ where: { isActive: true, importUrl: { not: null } }, select: { id: true } });
  const out: SyncResult[] = [];
  for (const c of conns) {
    try {
      out.push(await syncConnector(client, c.id, fetchText, now));
    } catch (err) {
      out.push({ connectorId: c.id, imported: 0, updated: 0, cancelled: 0, conflicts: 0, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return out;
}
