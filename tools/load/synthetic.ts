/**
 * Five years of synthetic history for load tests. Real seeded records are cloned as whole
 * "graphs" (a booking with its guests, claims, folio, receipts, journal entries, meals, tasks,
 * notifications, contact and enquiries; an expense with its journal entry) and placed back in
 * time, one stay after another in each home at ~70% occupancy, so the data has production's
 * shape: every row is a copy of something the app itself wrote. Triggers and FK checks are off
 * during the bulk insert (session_replication_role = replica); check and exclusion constraints
 * stay on, so calendars can't overlap and the books still balance.
 *
 *   npx tsx tools/load/synthetic.ts <database-url> [years=5]
 */
import { Client } from "pg";

type Col = { name: string; type: string; nullable: boolean };
type Catalog = { cols: Map<string, Col[]>; fks: { child: string; col: string; parent: string }[]; uniq: Map<string, Set<string>> };

const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
const SHARED = new Set(["organizationId", "propertyId", "legalEntityId", "providerAccountId", "accountId", "createdByMembershipId", "membershipId", "roleId"]);
/** Parents that belong to one booking / expense and are copied with it. */
const OWNED_PARENTS = new Set(["Contact", "JournalEntry", "Receipt", "PaymentIntent", "Folio", "Invoice", "BookingUnit", "BookingGuest"]);
/** Never copied (shared configuration, people, platform). */
const SKIP = new Set(["DataRequest", "Unit", "Property", "Organization", "LegalEntity", "LedgerAccount", "Membership", "User", "Vendor", "RatePlan", "AddOn", "MediaAsset", "GuestIdDocument", "Quote", "CouponRedemption", "ChannelReservation"]);

async function catalog(db: Client): Promise<Catalog> {
  const cols = new Map<string, Col[]>();
  for (const r of (await db.query(`SELECT table_name t, column_name c, data_type d, is_nullable n FROM information_schema.columns WHERE table_schema='public' ORDER BY ordinal_position`)).rows) {
    if (!cols.has(r.t)) cols.set(r.t, []);
    cols.get(r.t)!.push({ name: r.c, type: r.d, nullable: r.n === "YES" });
  }
  const fks = (await db.query(`SELECT c.conrelid::regclass::text child, a.attname col, c.confrelid::regclass::text parent FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[array_length(c.conkey,1)] WHERE c.contype='f' AND c.connamespace='public'::regnamespace`)).rows
    .map((r) => ({ child: r.child.replace(/"/g, ""), col: r.col, parent: r.parent.replace(/"/g, "") }));
  for (const [t, cs] of cols) if (cs.some((c) => c.name === "bookingId") && !fks.some((f) => f.child === t && f.col === "bookingId")) fks.push({ child: t, col: "bookingId", parent: "Booking" });
  const uniq = new Map<string, Set<string>>();
  for (const r of (await db.query(`SELECT i.indrelid::regclass::text t, a.attname c FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum = ANY(i.indkey) WHERE i.indisunique AND NOT i.indisprimary AND i.indrelid::regclass::text NOT LIKE 'pg_%'`)).rows) {
    const t = r.t.replace(/"/g, "");
    if (!uniq.has(t)) uniq.set(t, new Set());
    uniq.get(t)!.add(r.c);
  }
  return { cols, fks, uniq };
}

/** Every row reachable from the roots: children, and the owned parents of anything collected. */
async function collect(db: Client, cat: Catalog, root: string, ids: string[]) {
  const set = new Map<string, Set<string>>([[root, new Set(ids)]]);
  for (let changed = true; changed; ) {
    changed = false;
    for (const f of cat.fks) {
      if (SKIP.has(f.child) || SKIP.has(f.parent)) continue;
      const add = async (table: string, sql: string, params: unknown[]) => {
        const got = (await db.query(sql, params)).rows.map((r) => r.id as string).filter(Boolean);
        if (!set.has(table)) set.set(table, new Set());
        const s = set.get(table)!;
        for (const id of got) if (!s.has(id)) { s.add(id); changed = true; }
      };
      const parentIds = set.get(f.parent);
      // a contact's other bookings and payments are not part of this stay
      const contactChild = f.parent === "Contact" && !["Enquiry", "Message", "ContactNote", "ContactConsent"].includes(f.child);
      if (parentIds?.size && f.child !== f.parent && !contactChild) await add(f.child, `SELECT id::text FROM ${q(f.child)} WHERE ${q(f.col)} = ANY($1::uuid[])`, [[...parentIds]]);
      const childIds = set.get(f.child);
      if (childIds?.size && OWNED_PARENTS.has(f.parent) && f.child !== f.parent) await add(f.parent, `SELECT ${q(f.col)}::text id FROM ${q(f.child)} WHERE id = ANY($1::uuid[]) AND ${q(f.col)} IS NOT NULL`, [[...childIds]]);
    }
  }
  return set;
}

/**
 * Copies every collected row once per slot: new ids (md5 of old id + slot), references inside
 * the graph remapped, the template home swapped for the slot's home, every date moved by the
 * slot's shift, unique text made unique.
 */
async function cloneGraph(db: Client, cat: Catalog, set: Map<string, Set<string>>, slots: { k: number; shift: number; unit: string | null }[], templateUnit: string | null) {
  await db.query(`CREATE TEMP TABLE IF NOT EXISTS _ids (id uuid PRIMARY KEY); TRUNCATE _ids; CREATE TEMP TABLE IF NOT EXISTS _slots (k int, shift int, unit uuid); TRUNCATE _slots`);
  const all = [...set.values()].flatMap((s) => [...s]);
  await db.query(`INSERT INTO _ids SELECT unnest($1::uuid[]) ON CONFLICT DO NOTHING`, [all]);
  await db.query(`INSERT INTO _slots SELECT * FROM unnest($1::int[], $2::int[], $3::uuid[])`, [slots.map((s) => s.k), slots.map((s) => s.shift), slots.map((s) => s.unit)]);
  let rows = 0;
  for (const [table, ids] of set) {
    if (!ids.size) continue;
    const uniq = cat.uniq.get(table) ?? new Set();
    const parts: string[] = [];
    for (const c of cat.cols.get(table)!) {
      const col = `t.${q(c.name)}`;
      const map = `md5(${col}::text || '~' || s.k)::uuid`;
      if (c.name === "id") parts.push(`'id', ${map}`);
      else if (c.type === "uuid" && !SHARED.has(c.name)) {
        const unit = templateUnit ? `WHEN ${col} = '${templateUnit}'::uuid THEN coalesce(s.unit, ${col})` : "";
        const fallback = uniq.has(c.name) && c.nullable ? "NULL" : col;
        parts.push(`'${c.name}', CASE WHEN ${col} IS NULL THEN NULL WHEN ${col} IN (SELECT id FROM _ids) THEN ${map} ${unit} ELSE ${fallback} END`);
      } else if (c.type === "date") parts.push(`'${c.name}', ${col} + s.shift`);
      else if (c.type.startsWith("timestamp")) parts.push(`'${c.name}', ${col} + make_interval(days => s.shift)`);
      else if (c.type === "text" && (uniq.has(c.name) || /^(sourceId|entityId|dedupeKey)$/.test(c.name))) {
        parts.push(`'${c.name}', CASE WHEN ${col} IS NULL THEN NULL WHEN ${col} ~ '^[0-9a-f-]{36}$' AND ${col}::uuid IN (SELECT id FROM _ids) THEN md5(${col} || '~' || s.k) ${uniq.has(c.name) ? `ELSE ${col} || '~' || s.k` : `ELSE ${col}`} END`);
      } else if (c.type === "integer" && uniq.has(c.name)) parts.push(`'${c.name}', ${col} + 1000000 + s.k * 1000`);
    }
    // jsonb_build_object takes at most 100 arguments: merge chunks
    const chunks: string[] = [];
    for (let i = 0; i < parts.length; i += 40) chunks.push(`jsonb_build_object(${parts.slice(i, i + 40).join(", ")})`);
    const sql = `INSERT INTO ${q(table)} SELECT (jsonb_populate_record(NULL::${q(table)}, to_jsonb(t) || ${chunks.join(" || ")})).* FROM ${q(table)} t CROSS JOIN _slots s WHERE t.id = ANY($1::uuid[])`;
    rows += (await db.query(sql, [[...ids]])).rowCount ?? 0;
  }
  return rows;
}

const rnd = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

export async function generate(url: string, opts: { years?: number; log?: (s: string) => void } = {}) {
  const years = opts.years ?? 5;
  const log = opts.log ?? console.log;
  const db = new Client({ connectionString: url });
  await db.connect();
  const t0 = Date.now();
  try {
    const cat = await catalog(db);
    await db.query("SET session_replication_role = replica");
    // templates: single-home stays already closed
    // the claim (with its turnover buffer) decides how long the home is taken, relative to check-in
    const templates = (await db.query(`SELECT b.id, b."checkInDate"::text ci, bu."unitId"::text unit,
        (SELECT floor(extract(epoch FROM min(rc."startAt") - b."checkInDate"::timestamptz) / 86400)::int FROM "ResourceClaim" rc WHERE rc."bookingUnitId" = bu.id) lead,
        (SELECT ceil(extract(epoch FROM max(rc."blockedUntil") - min(rc."startAt")) / 86400)::int FROM "ResourceClaim" rc WHERE rc."bookingUnitId" = bu.id) nights
      FROM "Booking" b JOIN "BookingUnit" bu ON bu."bookingId" = b.id WHERE b.status IN ('CHECKED_OUT','CLOSED') AND b."quoteId" IS NULL
      AND (SELECT count(*) FROM "BookingUnit" x WHERE x."bookingId" = b.id) = 1
      AND (SELECT count(*) FROM "ResourceClaim" rc WHERE rc."bookingUnitId" = bu.id AND rc."unitId" = bu."unitId") = (SELECT count(*) FROM "ResourceClaim" rc WHERE rc."bookingUnitId" = bu.id)
      ORDER BY b.code`)).rows
      .filter((t) => t.nights != null && t.lead >= 0) as { id: string; ci: string; nights: number; lead: number; unit: string }[];
    const homes = [...new Set(templates.map((t) => t.unit))];
    const earliest = (await db.query(`SELECT min("checkInDate")::text d FROM "Booking"`)).rows[0].d as string;
    const day = (s: string) => Math.round(Date.parse(`${s}T00:00:00Z`) / 86_400_000);
    const end = day(earliest) - 3;
    const start = end - years * 365;
    const r = rnd(42);
    const byTemplate = new Map<string, { k: number; shift: number; unit: string }[]>();
    let k = 0;
    for (const home of homes) {
      for (let d = start; d < end; ) {
        const t = templates[Math.floor(r() * templates.length)];
        if (d + t.nights >= end) break;
        if (!byTemplate.has(t.id)) byTemplate.set(t.id, []);
        byTemplate.get(t.id)!.push({ k: ++k, shift: d - day(t.ci), unit: home });
        d += t.nights + (r() < 0.45 ? 0 : 1 + Math.floor(r() * 2.2)); // back-to-back or a night or two free → ~70% occupancy
      }
    }
    let rows = 0;
    for (const t of templates) {
      const slots = byTemplate.get(t.id);
      if (!slots?.length) continue;
      const set = await collect(db, cat, "Booking", [t.id]);
      if (process.env.SYNTH_DEBUG) log(`${t.id}: ${[...set].map(([k, v]) => `${k}=${v.size}`).join(" ")}`);
      rows += await cloneGraph(db, cat, set, slots, t.unit);
    }
    const stays = k;
    log(`bookings: ${stays} stays over ${years} years (${rows} rows)`);

    // expenses (~6 a week) with their journal entries
    const exp = (await db.query(`SELECT id, "incurredAt"::date::text d FROM "Expense" WHERE "journalEntryId" IS NOT NULL ORDER BY "incurredAt"`)).rows as { id: string; d: string }[];
    let n = 0;
    for (const e of exp) {
      const set = await collect(db, cat, "Expense", [e.id]);
      const per = Math.ceil((years * 52 * 6) / Math.max(1, exp.length));
      const slots = Array.from({ length: per }, () => ({ k: ++k, shift: start + Math.floor(r() * (end - start)) - day(e.d), unit: null }));
      n += await cloneGraph(db, cat, set, slots, null);
    }
    log(`expenses: ${n} rows`);

    // enquiries that never booked (~4 per stay) and the audit trail
    const enq = (await db.query(`SELECT id, "createdAt"::date::text d FROM "Enquiry" WHERE "contactId" IS NULL OR status IN ('LOST','NEW','CONTACTED') LIMIT 20`)).rows as { id: string; d: string }[];
    n = 0;
    for (const e of enq) {
      const slots = Array.from({ length: Math.ceil((stays * 3) / Math.max(1, enq.length)) }, () => ({ k: ++k, shift: start + Math.floor(r() * (end - start)) - day(e.d), unit: null }));
      n += await cloneGraph(db, cat, new Map([["Enquiry", new Set([e.id])]]), slots, null);
    }
    log(`enquiries: ${n}`);
    // audit trail and staff/guest notifications: generated (the seed writes none), ~80 and ~12 per stay
    const org = (await db.query(`SELECT "organizationId" o, id p FROM "Property" LIMIT 1`)).rows[0];
    n = (await db.query(`INSERT INTO "AuditLog" (id, "organizationId", "propertyId", "actorKind", action, "entityType", "entityId", "createdAt", "updatedAt")
      SELECT gen_random_uuid(), $1, $2, (ARRAY['staff','staff','guest','system'])[1 + (i % 4)], (ARRAY['booking.updated','receipt.recorded','expense.created','guestid.viewed','meal.updated','task.done'])[1 + (i % 6)],
        'Booking', gen_random_uuid()::text, ts, ts FROM (SELECT i, (now() - make_interval(days => $3) + make_interval(secs => i * ($3 * 86400.0 / $4))) ts FROM generate_series(1, $4) i) g`, [org.o, org.p, years * 365, stays * 80])).rowCount ?? 0;
    log(`audit log: ${n}`);
    n = (await db.query(`INSERT INTO "Notification" (id, "organizationId", "propertyId", event, channel, recipient, payload, "dedupeKey", state, "scheduledFor", "sentAt", "createdAt", "updatedAt", audience)
      SELECT gen_random_uuid(), $1, $2, (ARRAY['booking.confirmed','pre_arrival','balance_due','review_request','staff.alert'])[1 + (i % 5)], (ARRAY['EMAIL','WHATSAPP','IN_APP'])[1 + (i % 3)]::"NotificationChannel",
        '+9190000' || lpad((i % 99999)::text, 5, '0'), '{}'::jsonb, 'synthetic:' || i, 'SENT'::"MessageState", ts, ts, ts, ts, CASE WHEN i % 5 = 4 THEN 'staff' ELSE 'guest' END
      FROM (SELECT i, (now() - make_interval(days => $3) + make_interval(secs => i * ($3 * 86400.0 / $4))) ts FROM generate_series(1, $4) i) g`, [org.o, org.p, years * 365, stays * 12])).rowCount ?? 0;
    log(`notifications: ${n}`);
    await db.query("SET session_replication_role = origin");
    await db.query("ANALYZE");
    const counts = (await db.query(`SELECT 'Booking' t, count(*) FROM "Booking" UNION ALL SELECT 'Contact', count(*) FROM "Contact" UNION ALL SELECT 'Enquiry', count(*) FROM "Enquiry"
      UNION ALL SELECT 'Receipt', count(*) FROM "Receipt" UNION ALL SELECT 'JournalEntry', count(*) FROM "JournalEntry" UNION ALL SELECT 'JournalLine', count(*) FROM "JournalLine"
      UNION ALL SELECT 'Expense', count(*) FROM "Expense" UNION ALL SELECT 'ResourceClaim', count(*) FROM "ResourceClaim" UNION ALL SELECT 'MealService', count(*) FROM "MealService"
      UNION ALL SELECT 'Notification', count(*) FROM "Notification" UNION ALL SELECT 'AuditLog', count(*) FROM "AuditLog"`)).rows;
    const tb = (await db.query(`SELECT sum("debitPaise") - sum("creditPaise") diff FROM "JournalLine"`)).rows[0].diff;
    log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s; trial balance difference ${tb}`);
    return { counts: Object.fromEntries(counts.map((c) => [c.t, Number(c.count)])), trialBalanceDiff: Number(tb), seconds: (Date.now() - t0) / 1000 };
  } finally {
    await db.end();
  }
}

if (process.argv[1]?.endsWith("synthetic.ts")) {
  const url = process.argv[2];
  if (!url || !/load|test/i.test(new URL(url).pathname)) throw new Error("give a database url whose name contains 'load' or 'test'");
  generate(url, { years: Number(process.argv[3] ?? 5) }).then((r) => console.table(r.counts));
}
