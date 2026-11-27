import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Db } from "@/lib/db/scoped";
import { fiscalYear, localDate } from "@/lib/format/dates";
import { nextNumber } from "@/server/payments/ledger";

/**
 * Booking documents as PDF (library; the caller has checked access).
 *
 * - Payment receipt: one per verified receipt (RCPT/… number).
 * - Bill: the stay's charges. It is a GST TAX INVOICE only when the seller is GST-registered
 *   (legal entity has a GSTIN and status "registered") AND its tax profile is APPROVED
 *   (DEC-02/03). Then a numbered Invoice (INV/<FY>/NNNN) is issued once and re-printed
 *   identically; intra-state supplies split GST into CGST + SGST, inter-state use IGST.
 *   Otherwise it is a "bill of stay", clearly marked as not a tax invoice.
 */

const rs = (p: number) => `Rs. ${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const SAC: Record<string, string> = { ACCOMMODATION_WITH_MEALS: "996311", ACCOMMODATION_ROOM_ONLY: "996311", FOOD: "996331", EVENT: "997212", OTHER_SERVICE: "999799", EXEMPT: "" };

export type Seller = { name: string; address: string; gstin: string | null; registered: boolean; stateCode: string; taxProfileId: string | null };

export async function sellerFor(db: Db, propertyId: string): Promise<Seller> {
  const p = await db.property.findUniqueOrThrow({
    where: { id: propertyId },
    select: { name: true, addressLine1: true, addressLine2: true, city: true, state: true, pincode: true, legalEntity: { select: { id: true, name: true, gstin: true, gstStatus: true, stateCode: true, address: true } } },
  });
  const profile = await db.taxProfile.findFirst({ where: { legalEntityId: p.legalEntity.id, status: "APPROVED", effectiveTo: null }, select: { id: true } });
  const registered = p.legalEntity.gstStatus === "registered" && !!p.legalEntity.gstin && !!profile;
  return {
    name: p.legalEntity.name, gstin: p.legalEntity.gstin, registered, stateCode: p.legalEntity.stateCode, taxProfileId: profile?.id ?? null,
    address: [p.addressLine1, p.addressLine2, p.city, p.state, p.pincode].filter(Boolean).join(", ") || p.legalEntity.address,
  };
}

async function bookingForDocs(db: Db, bookingId: string) {
  return db.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: {
      id: true, code: true, status: true, propertyId: true, organizationId: true, checkInDate: true, checkOutDate: true, adults: true, childAges: true,
      billingName: true, billingGstin: true, billingAddress: true,
      contact: { select: { firstName: true, lastName: true, phoneE164: true, email: true } },
      property: { select: { name: true, timezone: true, state: true } },
      bookingUnits: { select: { unit: { select: { name: true } } } },
      folios: { where: { kind: "STAY" }, select: { folioLines: { where: { voidedAt: null }, select: { id: true, description: true, serviceDate: true, quantity: true, unitPricePaise: true, amountPaise: true, taxRateBp: true, taxPaise: true, taxCategory: true }, orderBy: { serviceDate: "asc" } } } },
    },
  });
}

/** Issues the booking's tax invoice once (registered sellers, after check-out). Returns its id, or null when not applicable. */
export async function ensureTaxInvoice(db: Db, bookingId: string, now = new Date()): Promise<string | null> {
  const existing = await db.invoice.findFirst({ where: { bookingId, kind: "TAX_INVOICE", status: "ISSUED" }, select: { id: true } });
  if (existing) return existing.id;
  const b = await bookingForDocs(db, bookingId);
  const seller = await sellerFor(db, b.propertyId);
  if (!seller.registered || !["CHECKED_OUT", "CLOSED"].includes(b.status)) return null;
  const lines = b.folios.flatMap((f) => f.folioLines);
  const buyerState = b.billingGstin ? b.billingGstin.slice(0, 2) : seller.stateCode;
  const intra = buyerState === seller.stateCode || !b.billingGstin; // B2C: place of supply = where the hotel is
  const taxable = lines.reduce((s, l) => s + l.amountPaise, 0);
  const tax = lines.reduce((s, l) => s + l.taxPaise, 0);
  const cgst = intra ? Math.floor(tax / 2) : 0;
  const sgst = intra ? tax - cgst : 0;
  const date = localDate(now, b.property.timezone);
  const series = `INV/${fiscalYear(date)}`;
  const le = await db.property.findUniqueOrThrow({ where: { id: b.propertyId }, select: { legalEntityId: true } });
  const number = await nextNumber(db, {
    organizationId: b.organizationId, propertyId: b.propertyId, series, width: 4,
    existingMax: async () => (await db.invoice.findFirst({ where: { legalEntityId: le.legalEntityId, kind: "TAX_INVOICE", series }, orderBy: { number: "desc" }, select: { number: true } }))?.number ?? null,
  });
  const paid = await db.receiptAllocation.aggregate({ where: { bookingId, receipt: { status: "VERIFIED" } }, _sum: { amountPaise: true } });
  const inv = await db.invoice.create({
    data: {
      organizationId: b.organizationId, propertyId: b.propertyId, legalEntityId: le.legalEntityId, bookingId, kind: "TAX_INVOICE", status: "ISSUED",
      series, number, fiscalYear: fiscalYear(date), issuedAt: now,
      sellerSnapshot: { name: seller.name, gstin: seller.gstin, address: seller.address, stateCode: seller.stateCode },
      buyerName: b.billingName ?? [b.contact.firstName, b.contact.lastName].filter(Boolean).join(" "), buyerGstin: b.billingGstin, buyerAddress: b.billingAddress,
      placeOfSupply: seller.stateCode, taxProfileId: seller.taxProfileId, subtotalPaise: taxable, cgstPaise: cgst, sgstPaise: sgst, igstPaise: intra ? 0 : tax,
      totalPaise: taxable + tax, advancesAppliedPaise: paid._sum.amountPaise ?? 0,
    },
    select: { id: true },
  });
  await db.invoiceLine.createMany({
    data: lines.map((l) => ({
      organizationId: b.organizationId, propertyId: b.propertyId, invoiceId: inv.id, folioLineId: l.id, description: l.description,
      sacCode: l.taxCategory ? SAC[l.taxCategory] || null : null, quantity: l.quantity, unitPricePaise: l.unitPricePaise,
      taxableValuePaise: l.amountPaise, taxRateBp: l.taxRateBp, taxPaise: l.taxPaise, totalPaise: l.amountPaise + l.taxPaise,
    })),
  });
  return inv.id;
}

// ── PDF drawing ─────────────────────────────────────────────────────────────

const INK = rgb(0.118, 0.169, 0.271);
const FIELD = rgb(0.18, 0.318, 0.204);
const MUTED = rgb(0.4, 0.43, 0.5);
// Standard PDF fonts are WinAnsi: keep text to that range (₹ becomes "Rs.", odd characters drop out).
const safe = (s: string) => s.replace(/₹/g, "Rs.").replace(/[–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/·/g, "-").replace(/[^\x20-\x7E\xA0-\xFF]/g, "");

class Sheet {
  page: PDFPage;
  y = 800;
  constructor(private doc: PDFDocument, readonly font: PDFFont, readonly bold: PDFFont) {
    this.page = doc.addPage([595.28, 841.89]); // A4
  }
  text(s: string, x: number, opts: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; right?: boolean } = {}) {
    const size = opts.size ?? 10;
    const f = opts.bold ? this.bold : this.font;
    const t = safe(s);
    const w = f.widthOfTextAtSize(t, size);
    this.page.drawText(t, { x: opts.right ? x - w : x, y: this.y, size, font: f, color: opts.color ?? INK });
  }
  wrap(s: string, x: number, width: number, size = 10): number {
    const words = safe(s).split(/\s+/);
    let line = "";
    let lines = 0;
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (this.font.widthOfTextAtSize(next, size) > width && line) {
        this.page.drawText(line, { x, y: this.y - lines * (size + 3), size, font: this.font, color: INK });
        lines++;
        line = w;
      } else line = next;
    }
    if (line) { this.page.drawText(line, { x, y: this.y - lines * (size + 3), size, font: this.font, color: INK }); lines++; }
    return lines;
  }
  rule(color = rgb(0.85, 0.86, 0.88)) {
    this.page.drawLine({ start: { x: 48, y: this.y }, end: { x: 547, y: this.y }, thickness: 0.7, color });
  }
  down(n: number) {
    this.y -= n;
    if (this.y < 70) { this.page = this.doc.addPage([595.28, 841.89]); this.y = 800; }
  }
}

async function sheet() {
  const doc = await PDFDocument.create();
  const s = new Sheet(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  return { doc, s };
}

function header(s: Sheet, seller: Seller, title: string, sub: string) {
  s.text(seller.name, 48, { size: 16, bold: true, color: FIELD });
  s.text(title, 547, { size: 14, bold: true, right: true });
  s.down(16);
  s.wrap(seller.address, 48, 300, 9);
  s.text(sub, 547, { size: 9, right: true, color: MUTED });
  s.down(14);
  if (seller.gstin && seller.registered) { s.text(`GSTIN ${seller.gstin}`, 48, { size: 9 }); s.down(12); }
  s.down(8);
  s.rule(FIELD);
  s.down(20);
}

/** The bill for the stay: a tax invoice for registered sellers, otherwise a bill of stay. */
export async function stayBillPdf(db: Db, bookingId: string): Promise<{ bytes: Uint8Array; filename: string }> {
  const b = await bookingForDocs(db, bookingId);
  const seller = await sellerFor(db, b.propertyId);
  const invoice = await db.invoice.findFirst({ where: { bookingId, kind: "TAX_INVOICE", status: "ISSUED" }, include: { invoiceLines: true } });
  const { doc, s } = await sheet();
  const taxInvoice = !!invoice;
  header(s, seller, taxInvoice ? "TAX INVOICE" : "BILL OF STAY", taxInvoice ? `${invoice!.number} - ${iso(invoice!.issuedAt!)}` : `Booking ${b.code}`);

  const guest = [b.contact.firstName, b.contact.lastName].filter(Boolean).join(" ");
  s.text("Billed to", 48, { size: 9, color: MUTED }); s.text("Stay", 320, { size: 9, color: MUTED }); s.down(13);
  s.text(invoice?.buyerName ?? b.billingName ?? guest, 48, { bold: true }); s.text(`${b.bookingUnits.map((u) => u.unit.name).join(", ")} - ${b.code}`, 320, { bold: true }); s.down(13);
  if (b.billingGstin) { s.text(`GSTIN ${b.billingGstin}`, 48); }
  s.text(`${iso(b.checkInDate)} to ${iso(b.checkOutDate)}, ${b.adults} adult${b.adults === 1 ? "" : "s"}${b.childAges.length ? `, ${b.childAges.length} child${b.childAges.length === 1 ? "" : "ren"}` : ""}`, 320); s.down(13);
  if (b.billingAddress) { const n = s.wrap(b.billingAddress, 48, 240, 9); s.down(12 * n); } else if (b.contact.email) { s.text(b.contact.email, 48, { size: 9 }); s.down(12); }
  if (taxInvoice) { s.text(`Place of supply: state code ${invoice!.placeOfSupply}`, 320, { size: 9 }); s.down(12); }
  s.down(14);

  // table
  const cols = taxInvoice ? { desc: 48, sac: 300, rate: 360, taxable: 450, tax: 547 } : { desc: 48, sac: 0, rate: 360, taxable: 450, tax: 547 };
  s.text("Description", cols.desc, { size: 9, bold: true }); if (taxInvoice) s.text("SAC", cols.sac, { size: 9, bold: true });
  s.text("GST", cols.rate, { size: 9, bold: true }); s.text("Amount", cols.taxable, { size: 9, bold: true, right: true }); s.text("GST amt", cols.tax, { size: 9, bold: true, right: true });
  s.down(8); s.rule(); s.down(14);
  const lines = invoice
    ? invoice.invoiceLines.map((l) => ({ description: l.description, sac: l.sacCode ?? "", rateBp: l.taxRateBp, amount: l.taxableValuePaise, tax: l.taxPaise }))
    : b.folios.flatMap((f) => f.folioLines).map((l) => ({ description: `${l.description}`, sac: "", rateBp: l.taxRateBp, amount: l.amountPaise, tax: l.taxPaise }));
  for (const l of lines) {
    const n = s.wrap(l.description, cols.desc, taxInvoice ? 240 : 300, 9);
    if (taxInvoice) s.text(l.sac, cols.sac, { size: 9 });
    s.text(`${l.rateBp / 100}%`, cols.rate, { size: 9 });
    s.text(rs(l.amount), cols.taxable, { size: 9, right: true });
    s.text(rs(l.tax), cols.tax, { size: 9, right: true });
    s.down(12 * n + 4);
  }
  s.rule(); s.down(16);
  const taxable = lines.reduce((x, l) => x + l.amount, 0);
  const tax = lines.reduce((x, l) => x + l.tax, 0);
  const row = (label: string, v: number, bold = false) => { s.text(label, 400, { bold, right: true }); s.text(rs(v), 547, { bold, right: true }); s.down(14); };
  row("Taxable value", taxable);
  if (invoice && invoice.igstPaise) row("IGST", invoice.igstPaise);
  else if (invoice) { row("CGST", invoice.cgstPaise); row("SGST", invoice.sgstPaise); }
  else row("GST", tax);
  row("Total", taxable + tax, true);
  const paid = await db.receiptAllocation.aggregate({ where: { bookingId, receipt: { status: "VERIFIED" } }, _sum: { amountPaise: true } });
  const refunded = await db.refund.aggregate({ where: { bookingId, status: "SUCCEEDED" }, _sum: { amountPaise: true } });
  const net = (paid._sum.amountPaise ?? 0) - (refunded._sum.amountPaise ?? 0);
  row("Paid", net);
  row("Balance due", Math.max(0, taxable + tax - net), true);
  s.down(16);
  s.wrap(taxInvoice
    ? "This is a computer-generated tax invoice and does not need a signature."
    : seller.registered
      ? "Your GST tax invoice is issued at check-out. This bill lists the charges so far."
      : "This is not a tax invoice. The GST shown is as quoted at booking while our GST registration is being completed; a tax invoice will be issued once it is.", 48, 499, 8);
  return { bytes: await doc.save(), filename: `${taxInvoice ? invoice!.number!.replace(/\//g, "-") : `bill-${b.code}`}.pdf` };
}

/** A payment receipt for one verified receipt of the booking. */
export async function receiptPdf(db: Db, bookingId: string, receiptId: string): Promise<{ bytes: Uint8Array; filename: string } | null> {
  const r = await db.receipt.findFirst({
    where: { id: receiptId, status: "VERIFIED", receiptAllocations: { some: { bookingId } } },
    select: { receiptNumber: true, amountPaise: true, receivedAt: true, method: true, providerTxnId: true, payerReference: true, receiptAllocations: { where: { bookingId }, select: { taxableAmountPaise: true, taxPaise: true } } },
  });
  if (!r) return null;
  const b = await bookingForDocs(db, bookingId);
  const seller = await sellerFor(db, b.propertyId);
  const { doc, s } = await sheet();
  header(s, seller, "PAYMENT RECEIPT", `${r.receiptNumber ?? "-"} - ${localDate(r.receivedAt, b.property.timezone)}`);
  const kv = (k: string, v: string) => { s.text(k, 48, { color: MUTED }); s.text(v, 200); s.down(16); };
  kv("Received from", b.billingName ?? [b.contact.firstName, b.contact.lastName].filter(Boolean).join(" "));
  kv("Booking", `${b.code} - ${b.bookingUnits.map((u) => u.unit.name).join(", ")}`);
  kv("Stay", `${iso(b.checkInDate)} to ${iso(b.checkOutDate)}`);
  kv("Method", r.method === "GATEWAY" ? "Online (Razorpay)" : r.method.replace(/_/g, " ").toLowerCase());
  if (r.providerTxnId || r.payerReference) kv("Reference", r.providerTxnId ?? r.payerReference ?? "");
  s.down(6); s.rule(); s.down(22);
  s.text("Amount received", 48, { size: 12, bold: true }); s.text(rs(r.amountPaise), 547, { size: 14, bold: true, right: true, color: FIELD });
  s.down(26);
  s.wrap(seller.registered ? "Advance received against the stay above. GST on advances is accounted for in the tax invoice issued at check-out." : "Advance received against the stay above. This receipt is not a tax invoice.", 48, 499, 8);
  return { bytes: await doc.save(), filename: `${(r.receiptNumber ?? "receipt").replace(/\//g, "-")}.pdf` };
}
