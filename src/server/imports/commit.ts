// access: system — runs only from commitImport (import.manage, Owner), after the dry run.
// Imported bookings are inserted in their real state (CONFIRMED / CLOSED / CANCELLED), which the
// database allows only for system writers; the dates still go through the availability engine.
import "server-only";
import { systemPrisma } from "@/lib/db/client";
import { addDays } from "@/lib/format/dates";
import { nextBookingCode } from "@/lib/format/booking-code.server";
import { claimUnits, loadProperty, resolveWindow } from "@/server/availability/engine";
import { postImportedAdvance, postManual } from "@/server/books/post";
import { accountsFor } from "@/server/books/accounts-db";
import { receiptNumber } from "@/server/payments/ledger";
import { planMeals } from "@/server/payments/settle";
import { defaultProvisioner } from "@/server/auth/provisioner";
import { ensureGuestLogin } from "@/server/guests/ensure-guest-login";

type Tx = Parameters<Parameters<ReturnType<typeof systemPrisma>["$transaction"]>[0]>[0];
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const split = (name: string) => { const [first, ...rest] = name.trim().split(/\s+/); return { firstName: first, lastName: rest.join(" ") || null }; };

async function contactFor(tx: Tx, base: { organizationId: string; propertyId: string; batchId: string }, g: { name: string; phone: string | null; email: string | null }) {
  const or = [...(g.phone ? [{ phoneE164: g.phone }] : []), ...(g.email ? [{ email: g.email }] : [])];
  if (or.length) {
    const c = await tx.contact.findFirst({ where: { organizationId: base.organizationId, deletedAt: null, OR: or }, select: { id: true } });
    if (c) return c.id;
  }
  return (await tx.contact.create({ data: { organizationId: base.organizationId, propertyId: base.propertyId, ...split(g.name), phoneE164: g.phone, email: g.email, source: "IMPORT", importBatchId: base.batchId }, select: { id: true } })).id;
}

/**
 * Runs the imports the Owner approved (right after the click, and from the one-minute job if
 * that run was cut short). Each batch is claimed first, so two runners never import it twice.
 */
export async function runApprovedImports() {
  const sys = systemPrisma();
  const out: { batchId: string; imported: number; skipped: number; error?: string }[] = [];
  const approved = await sys.importBatch.findMany({ where: { status: "APPROVED" }, orderBy: { updatedAt: "asc" }, take: 5, select: { id: true, organizationId: true, approvedByMembershipId: true, mapping: true } });
  for (const b of approved) {
    const claimed = await sys.importBatch.updateMany({ where: { id: b.id, status: "APPROVED" }, data: { status: "IMPORTING" } });
    if (!claimed.count) continue;
    const cutover = (b.mapping as { cutover: string }).cutover;
    const actor = await sys.membership.findUniqueOrThrow({ where: { id: b.approvedByMembershipId! }, select: { userId: true } });
    try {
      const r = await commitBatch(b.id, { actorMembershipId: b.approvedByMembershipId!, cutover });
      await sys.auditLog.createMany({ data: [{ organizationId: b.organizationId, actorKind: "staff", actorUserId: actor.userId, actorMembershipId: b.approvedByMembershipId, action: "import.completed", entityType: "ImportBatch", entityId: b.id, after: r }] });
      out.push({ batchId: b.id, ...r });
    } catch (e) {
      const error = e instanceof Error ? e.message.slice(0, 500) : "failed";
      await sys.importBatch.update({ where: { id: b.id }, data: { status: "FAILED", mapping: { ...(b.mapping as object), failure: error } }, select: { id: true } });
      await sys.auditLog.createMany({ data: [{ organizationId: b.organizationId, actorKind: "system", action: "import.failed", entityType: "ImportBatch", entityId: b.id, after: { error } }] });
      out.push({ batchId: b.id, imported: 0, skipped: 0, error });
    }
  }
  return out;
}

/** All or nothing: every valid row of the batch, in one transaction. */
async function commitBatch(batchId: string, opts: { actorMembershipId: string; cutover: string }) {
  const sys = systemPrisma();
  const batch = await sys.importBatch.findUniqueOrThrow({ where: { id: batchId }, select: { id: true, kind: true, organizationId: true } });
  {
    const result = await sys.$transaction(async (tx) => {
      const prop = await tx.property.findFirstOrThrow({ where: { organizationId: batch.organizationId }, orderBy: { createdAt: "asc" }, select: { id: true, legalEntityId: true, timezone: true } });
      const base = { organizationId: batch.organizationId, propertyId: prop.id, batchId };
      const rows = await tx.importRow.findMany({ where: { batchId, status: "VALID" }, orderBy: { rowNumber: "asc" }, select: { id: true, rowNumber: true, normalised: true } });
      let imported = 0;
      const done = async (rowId: string, entityId: string | null) => { await tx.importRow.update({ where: { id: rowId }, data: { status: "IMPORTED", createdEntityId: entityId }, select: { id: true } }); imported++; };

      if (batch.kind === "CONTACTS") {
        for (const r of rows) {
          const n = r.normalised as { name: string; phone: string; email: string | null; city: string | null; birthday: string | null; anniversary: string | null; company: string | null; gstin: string | null; tags: string[]; notes: string | null; ref: string | null };
          const c = await tx.contact.create({
            data: { organizationId: base.organizationId, propertyId: base.propertyId, ...split(n.name), phoneE164: n.phone, email: n.email, city: n.city, birthday: n.birthday ? day(n.birthday) : null, anniversary: n.anniversary ? day(n.anniversary) : null, companyName: n.company, gstin: n.gstin, tags: n.tags, source: "IMPORT", importBatchId: batchId, originalRef: n.ref },
            select: { id: true },
          });
          if (n.notes) await tx.contactNote.create({ data: { organizationId: base.organizationId, contactId: c.id, body: n.notes, authorMembershipId: opts.actorMembershipId }, select: { id: true } });
          await done(r.id, c.id);
        }
      }

      if (batch.kind === "ENQUIRIES") {
        for (const r of rows) {
          const n = r.normalised as { date: string; name: string; phone: string | null; email: string | null; channel: string; sourceDetail: string | null; status: string; checkIn: string | null; checkOut: string | null; adults: number | null; message: string | null; lostReason: string | null; ref: string | null };
          const contactId = n.phone || n.email ? await contactFor(tx, base, n) : null;
          const at = new Date(`${n.date}T10:00:00+05:30`);
          const e = await tx.enquiry.create({
            data: {
              organizationId: base.organizationId, propertyId: base.propertyId, contactId, channel: n.channel as never, name: n.name, phoneE164: n.phone, email: n.email, adults: n.adults, message: n.message,
              status: n.status as never, lostReason: n.status === "LOST" ? (n.lostReason && n.lostReason.length >= 3 ? n.lostReason : "Not recorded (imported)") : n.lostReason, checkIn: n.checkIn ? day(n.checkIn) : null, checkOut: n.checkOut ? day(n.checkOut) : null, sourceDetail: n.sourceDetail,
              importBatchId: batchId, originalRef: n.ref, createdAt: at, wonAt: n.status === "WON" ? at : null, lostAt: n.status === "LOST" ? at : null, quotedAt: n.status === "QUOTED" ? at : null,
            },
            select: { id: true },
          });
          await done(r.id, e.id);
        }
      }

      if (batch.kind === "BOOKINGS") {
        const p = await loadProperty(tx, prop.id);
        const A = await accountsFor(tx, prop.legalEntityId);
        for (const r of rows) {
          const n = r.normalised as { ref: string; name: string; phone: string; email: string | null; unitId: string; unitName: string; checkIn: string; checkOut: string; adults: number; childAges: number[]; totalPaise: number; paidPaise: number; gstPct: number; cancelled: boolean; history: boolean; source: string; channel: string; notes: string | null; mealPlanId: string | null };
          const contactId = await contactFor(tx, base, n);
          const t = resolveWindow(p, { checkIn: n.checkIn, checkOut: n.checkOut });
          const status = n.cancelled ? "CANCELLED" : n.history ? "CLOSED" : "CONFIRMED";
          const paid = n.history ? n.totalPaise : n.paidPaise;
          const code = await nextBookingCode(tx, { organizationId: base.organizationId, propertyId: prop.id, at: day(n.checkIn), tz: prop.timezone });
          const now = new Date();
          const booking = await tx.booking.create({
            data: {
              organizationId: base.organizationId, propertyId: prop.id, code, contactId, kind: "STAY", status, source: n.source as never, channel: n.channel as never,
              startAt: t.startAt, endAt: t.endAt, checkInDate: day(n.checkIn), checkOutDate: day(n.checkOut), adults: n.adults, childAges: n.childAges,
              policySnapshot: { imported: true, batchId, note: "Booked in the previous system; its terms apply" }, specialRequests: n.notes,
              paymentPlan: "ADVANCE", requiredUpfrontPaise: n.paidPaise, paymentState: paid >= n.totalPaise ? "PAID" : paid > 0 ? "PARTIALLY_PAID" : "UNPAID",
              balanceDuePaise: n.cancelled || n.history ? 0 : n.totalPaise - n.paidPaise,
              confirmedAt: n.cancelled ? null : now, checkedInAt: n.history && !n.cancelled ? t.startAt : null, checkedOutAt: n.history && !n.cancelled ? t.endAt : null, closedAt: n.history && !n.cancelled ? t.endAt : null,
              cancelledAt: n.cancelled ? now : null, cancelReason: n.cancelled ? "Cancelled in the previous system" : null,
              importBatchId: batchId, originalRef: n.ref, importedHistory: n.history, createdByMembershipId: opts.actorMembershipId,
            },
            select: { id: true },
          });
          const bu = await tx.bookingUnit.create({ data: { organizationId: base.organizationId, propertyId: prop.id, bookingId: booking.id, unitId: n.unitId, adults: n.adults, childAges: n.childAges, mealPlanId: n.mealPlanId }, select: { id: true } });
          if (!n.cancelled) await claimUnits(tx, { propertyId: prop.id, unitId: n.unitId, window: { checkIn: n.checkIn, checkOut: n.checkOut }, kind: "BOOKING", bookingUnitId: bu.id });
          await tx.bookingStatusHistory.create({ data: { organizationId: base.organizationId, propertyId: prop.id, bookingId: booking.id, fromStatus: null, toStatus: status, trigger: "import", actorMembershipId: opts.actorMembershipId } });
          await tx.bookingGuest.create({ data: { organizationId: base.organizationId, propertyId: prop.id, bookingId: booking.id, fullName: n.name, isPrimary: true } });
          // the bill: one line for the stay, GST taken out of the total at the stated rate
          const taxable = Math.round((n.totalPaise * 100) / (100 + n.gstPct));
          const tax = n.totalPaise - taxable;
          const nights = Math.round((day(n.checkOut).getTime() - day(n.checkIn).getTime()) / 86_400_000);
          const folio = await tx.folio.create({ data: { organizationId: base.organizationId, propertyId: prop.id, bookingId: booking.id, kind: "STAY", isClosed: n.history || n.cancelled }, select: { id: true } });
          if (!n.cancelled) {
            await tx.folioLine.create({
              data: {
                organizationId: base.organizationId, propertyId: prop.id, folioId: folio.id, kind: "ACCOMMODATION", serviceDate: day(n.checkIn),
                description: `${n.unitName}, ${nights} night${nights === 1 ? "" : "s"} (booked in previous system, ref ${n.ref})`, quantity: 1, unitPricePaise: taxable, amountPaise: taxable,
                taxCategory: n.gstPct ? "ACCOMMODATION_WITH_MEALS" : "EXEMPT", taxRateBp: n.gstPct * 100, taxPaise: tax, sourceType: "import", sourceId: r.id,
              },
            });
          }
          // advance already received for a stay still to come: a receipt against opening balance equity
          if (!n.history && !n.cancelled && n.paidPaise > 0) {
            const receivedAt = new Date(`${addDays(opts.cutover, -1)}T18:00:00+05:30`);
            const number = await receiptNumber(tx, base.organizationId, prop.id, prop.legalEntityId, opts.cutover);
            const rc = await tx.receipt.create({
              data: {
                organizationId: base.organizationId, propertyId: prop.id, legalEntityId: prop.legalEntityId, contactId, method: "BANK_TRANSFER", purpose: "STAY", status: "VERIFIED", amountPaise: n.paidPaise,
                receivedAt, depositAccountId: A.opening_equity, payerReference: `Before go-live (ref ${n.ref})`.slice(0, 80), receiptNumber: number, // received in the previous system; the Owner's approval of the import is the verification
                enteredByMembershipId: null, verifiedByMembershipId: opts.actorMembershipId, verifiedAt: receivedAt,
              },
              select: { id: true },
            });
            const share = n.totalPaise ? n.paidPaise / n.totalPaise : 0;
            await tx.receiptAllocation.create({ data: { organizationId: base.organizationId, propertyId: prop.id, receiptId: rc.id, bookingId: booking.id, folioId: folio.id, amountPaise: n.paidPaise, taxableAmountPaise: Math.round(taxable * share), taxPaise: n.paidPaise - Math.round(taxable * share) } });
            await postImportedAdvance(tx, { receiptId: rc.id, date: opts.cutover, actorMembershipId: opts.actorMembershipId });
          }
          if (!n.history && !n.cancelled) await planMeals(tx, booking.id);
          await done(r.id, booking.id);
        }
      }

      if (batch.kind === "OPENING_BALANCES") {
        const lines = rows.map((r) => r.normalised as { accountId: string; debitPaise: number; creditPaise: number });
        const je = await postManual(tx, {
          legalEntityId: prop.legalEntityId, date: addDays(opts.cutover, -1), kind: "OPENING_BALANCE", actorMembershipId: opts.actorMembershipId,
          memo: `Opening balances at go-live (${opts.cutover}), imported`, lines: lines.map((l) => ({ accountId: l.accountId, debit: l.debitPaise, credit: l.creditPaise })),
        });
        for (const r of rows) await done(r.id, je);
      }

      const skipped = await tx.importRow.updateMany({ where: { batchId, status: { in: ["INVALID", "DUPLICATE_CANDIDATE"] } }, data: { status: "SKIPPED" } });
      await tx.importBatch.update({ where: { id: batchId }, data: { status: "COMPLETED", importedRows: imported }, select: { id: true } });
      return { imported, skipped: skipped.count };
    }, { timeout: 600_000, maxWait: 20_000 });
    // guests with a stay still to come get their sign-in (guest page, arrival form, balance link),
    // as any confirmed booking does. Outside the transaction: it talks to Supabase Auth.
    if (batch.kind === "BOOKINGS") {
      const upcoming = await sys.booking.findMany({ where: { importBatchId: batchId, status: "CONFIRMED", importedHistory: false, contact: { authUserId: null } }, select: { contactId: true }, distinct: ["contactId"] });
      for (const b of upcoming) await ensureGuestLogin(sys, defaultProvisioner(), b.contactId).catch((e) => console.error("[imports] guest login", b.contactId, e));
    }
    return { imported: result.imported, skipped: result.skipped };
  }
}
