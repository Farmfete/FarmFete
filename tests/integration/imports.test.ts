/**
 * Go-live import from Excel / CSV: a dry run writes nothing but the staged rows; bad rows and
 * duplicates are reported by line and skipped; past stays come in as history without touching
 * the books; stays to come take their dates, carry their advance as guest advances (against
 * opening balance equity, never a second time into the bank) and reach the kitchen; opening
 * balances must balance and go in once. Only the Owner imports.
 */
import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheTag: () => {}, cacheLife: () => {}, updateTag: () => {}, revalidateTag: () => {}, revalidatePath: () => {} }));

import { runApprovedImports } from "@/jobs/imports";
import { commitImport as approveImport, discardImport, importPreview, importTemplate, stageImport } from "@/server/imports/ops";
import { mapHeaders, parseDate, parsePaise } from "@/server/imports/kinds";
import { recogniseBooking } from "@/server/books/post";
import { db, seed, staffActor } from "../support/actors";

const CUTOVER = "2040-01-01";
const csv = (rows: (string | number)[][], name = "file.csv") => new File([rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n")], name, { type: "text/csv" });
async function xlsx(rows: (string | number | Date)[][], name = "file.xlsx") {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  for (const r of rows) ws.addRow(r);
  return new File([new Uint8Array(await wb.xlsx.writeBuffer())], name);
}
const stage = async (kind: Parameters<typeof stageImport.as>[1]["kind"], file: File) => {
  const owner = await staffActor("owner");
  const { batchId } = await stageImport.as(owner, { kind, file, cutover: CUTOVER });
  return { owner, batchId, preview: await importPreview.as(owner, batchId) };
};
/** The Owner's click, then the run that follows it. */
const commitImport = { as: async (owner: Awaited<ReturnType<typeof staffActor>>, id: string) => {
  await approveImport.as(owner, id);
  const r = (await runApprovedImports()).find((x) => x.batchId === id);
  if (!r) throw new Error("not run");
  if (r.error) throw new Error(r.error);
  return { imported: r.imported, skipped: r.skipped };
} };
const uniq = () => String(Date.now()).slice(-4) + String(Math.floor(Math.random() * 90 + 10));

describe("reading sheets", () => {
  it("understands Indian dates, rupee amounts and other people's column names", () => {
    expect(["2026-04-12", "12/04/2026", "12-04-26", "12 Apr 2026", "12-April-2026"].map(parseDate)).toEqual(Array(5).fill("2026-04-12"));
    expect(parseDate("31/02/2026")).toBeNull();
    expect(parsePaise("₹ 32,000.50")).toBe(3200050);
    expect(parsePaise("Rs. 1,00,000")).toBe(10000000);
    expect(parsePaise("")).toBeNull();
    expect(parsePaise("abc")).toBeNaN();
    const m = mapHeaders("BOOKINGS", ["Booking ID", "Guest", "Mobile", "Villa", "Arrival", "Departure", "Pax", "Amount", "Advance Paid", "Platform"]);
    expect(m.missing).toEqual([]);
    expect(m.map).toMatchObject({ ref: "Booking ID", name: "Guest", phone: "Mobile", unit: "Villa", checkIn: "Arrival", total: "Amount", paid: "Advance Paid", source: "Platform" });
    expect(mapHeaders("CONTACTS", ["Name"]).missing).toEqual(["Phone"]);
  });

  it("gives a template per kind", async () => {
    const t = await importTemplate.as(await staffActor("owner"), "BOOKINGS");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(t.bytes) as never);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Bookings", "Notes"]);
    expect(wb.worksheets[0].getRow(1).getCell(1).value).toBe("Booking ref");
  });
});

describe("clients", () => {
  it("dry run reports each row; import adds the good ones and skips duplicates", async () => {
    const u = uniq();
    const existing = await db().contact.findFirstOrThrow({ where: { organizationId: seed().organizationId, phoneE164: { not: null }, deletedAt: null }, select: { phoneE164: true } });
    const file = await xlsx([
      ["Name", "Mobile", "Email ID", "City", "DOB", "Remarks"],
      ["Meera Iyer", `98${u}11`, `meera${u}@example.com`, "Pune", "12/04/1990", "Vegetarian family"],
      ["Old Friend", existing.phoneE164!, "", "", "", ""],
      ["Bad Phone", "12345", "", "", "", ""],
      ["Meera Again", `+91 98${u}11`, "", "", "", ""],
    ]);
    const before = await db().contact.count();
    const { owner, batchId, preview } = await stage("CONTACTS", file);
    expect(await db().contact.count()).toBe(before); // dry run
    expect(preview.rows.map((r) => [r.rowNumber, r.status])).toEqual([[2, "VALID"], [3, "DUPLICATE_CANDIDATE"], [4, "INVALID"], [5, "DUPLICATE_CANDIDATE"]]);
    expect(preview.rows[2].errors[0]).toMatch(/isn't a phone number/);
    expect(preview.rows[3].errors[0]).toMatch(/row 2/);
    expect(await commitImport.as(owner, batchId)).toEqual({ imported: 1, skipped: 3 });
    const c = await db().contact.findFirstOrThrow({ where: { email: `meera${u}@example.com` }, select: { firstName: true, lastName: true, phoneE164: true, birthday: true, source: true, contactNotes: { select: { body: true } } } });
    expect(c).toMatchObject({ firstName: "Meera", lastName: "Iyer", phoneE164: `+9198${u}11`, source: "IMPORT", contactNotes: [{ body: "Vegetarian family" }] });
    expect(c.birthday?.toISOString().slice(0, 10)).toBe("1990-04-12");
    await expect(commitImport.as(owner, batchId)).rejects.toThrow(/Already imported/);
    await expect(stageImport.as(owner, { kind: "CONTACTS", file, cutover: CUTOVER })).rejects.toThrow(/already imported/);
  });

  it("only the Owner imports", async () => {
    await expect(stageImport.as(await staffActor("manager"), { kind: "CONTACTS", file: csv([["Name", "Phone"], ["A B", "9820000000"]]) })).rejects.toThrow();
    await expect(stageImport.as(await staffActor("caretaker"), { kind: "CONTACTS", file: csv([["Name", "Phone"], ["A B", "9820000000"]]) })).rejects.toThrow();
  });
});

describe("queries", () => {
  it("keep their date, source and status for the funnel", async () => {
    const u = uniq();
    const { owner, batchId, preview } = await stage("ENQUIRIES", csv([
      ["Date", "Name", "Phone", "Source", "Stage", "Arrival", "Departure", "Pax", "Requirement", "Query ID"],
      ["03/10/2039", "Kabir Shah", `97${u}22`, "Instagram", "Lost", "24/12/2039", "26/12/2039", "4", "Christmas", `Q-${u}`],
      ["05/10/2039", "Tara Das", "", "website", "won", "", "", "", "", ""],
      ["05/10/2041", "Too Late", "", "", "", "", "", "", "", ""],
      ["06/10/2039", "Odd", "", "", "maybe", "", "", "", "", ""],
    ]));
    expect(preview.rows.map((r) => r.status)).toEqual(["VALID", "VALID", "INVALID", "INVALID"]);
    await commitImport.as(owner, batchId);
    const e = await db().enquiry.findFirstOrThrow({ where: { originalRef: `Q-${u}` }, select: { status: true, channel: true, createdAt: true, lostAt: true, contactId: true, checkIn: true } });
    expect(e).toMatchObject({ status: "LOST", channel: "INSTAGRAM" });
    expect(e.createdAt.toISOString().slice(0, 10)).toBe("2039-10-03");
    expect(e.contactId).not.toBeNull();
    // the same file id again is a duplicate
    const again = await stage("ENQUIRIES", csv([["Date", "Name", "Query ID"], ["03/10/2039", "Kabir Shah", `Q-${u}`]]));
    expect(again.preview.rows[0].status).toBe("DUPLICATE_CANDIDATE");
    await discardImport.as(again.owner, again.batchId);
  });
});

describe("bookings", () => {
  const H = ["Booking ref", "Guest name", "Phone", "Home", "Check-in", "Check-out", "Adults", "Children's ages", "Total (₹)", "GST %", "Paid (₹)", "Meal plan", "Status", "Booked via", "Notes"];

  it("past stays are history; stays to come take their dates, carry their advance and reach the kitchen", async () => {
    const u = uniq();
    const sum = async () => (await db().$queryRaw<{ d: bigint; c: bigint }[]>`SELECT coalesce(sum("debitPaise"),0) d, coalesce(sum("creditPaise"),0) c FROM "JournalLine"`)[0];
    const { owner, batchId, preview } = await stage("BOOKINGS", await xlsx([
      H,
      [`OLD-${u}-1`, "Nisha Kulkarni", `96${u}33`, "The Nest", "2039-03-10", "2039-03-12", 2, "", "21000", "5", "21000", "", "", "Airbnb", ""],
      [`OLD-${u}-2`, "Vikram Sen", `95${u}44`, "papas villa", "10/03/2041", "13/03/2041", 4, "6, 9", "₹48,300", "5", "15,000", "MAP", "Confirmed", "WhatsApp", "Anniversary cake"],
      [`OLD-${u}-3`, "Clash Person", `94${u}55`, "Papa's Villa", "2041-03-12", "2041-03-14", 2, "", "20000", "", "", "", "", "", ""],
      [`OLD-${u}-4`, "Ghost Guest", `93${u}66`, "Treehouse", "2041-04-01", "2041-04-02", 2, "", "5000", "", "", "", "", "", ""],
      [`OLD-${u}-5`, "Called Off", `92${u}77`, "The Vanity", "2041-03-10", "2041-03-12", 2, "", "18000", "", "", "", "Cancelled", "", ""],
      [`OLD-${u}-6`, "Over Paid", `91${u}88`, "The Vanity", "2041-05-10", "2041-05-12", 2, "", "10000", "", "12000", "", "", "", ""],
    ]));
    expect(preview.rows.map((r) => [r.rowNumber, r.status])).toEqual([[2, "VALID"], [3, "VALID"], [4, "INVALID"], [5, "INVALID"], [6, "VALID"], [7, "INVALID"]]);
    expect(preview.rows[2].errors[0]).toMatch(/clash with row 3/);
    expect(preview.rows[3].errors[0]).toMatch(/No home called "Treehouse"/);
    expect(preview.rows[5].errors[0]).toMatch(/more than the total/);
    expect(preview.bookings).toMatchObject({ history: 1, upcoming: 1, cancelled: 1, advancesPaise: 1500000, duePaise: 3330000 });

    const books0 = await sum();
    expect(await commitImport.as(owner, batchId)).toEqual({ imported: 3, skipped: 3 });
    const books1 = await sum();
    expect(books1.d).toBe(books1.c); // still balanced

    const past = await db().booking.findFirstOrThrow({ where: { originalRef: `OLD-${u}-1` }, select: { id: true, status: true, importedHistory: true, channel: true, balanceDuePaise: true } });
    expect(past).toMatchObject({ status: "CLOSED", importedHistory: true, channel: "AIRBNB", balanceDuePaise: 0 });
    expect(await recogniseBooking(db(), past.id)).toEqual([]); // its revenue is in the old books
    expect(await db().journalLine.count({ where: { bookingId: past.id } })).toBe(0);

    const next = await db().booking.findFirstOrThrow({
      where: { originalRef: `OLD-${u}-2` },
      select: { id: true, code: true, status: true, balanceDuePaise: true, childAges: true, specialRequests: true, bookingUnits: { select: { unit: { select: { name: true } }, resourceClaims: { where: { active: true }, select: { id: true } } } } },
    });
    expect(next).toMatchObject({ status: "CONFIRMED", balanceDuePaise: 3330000, childAges: [6, 9], specialRequests: "Anniversary cake" });
    // the guest of a stay to come can sign in (guest page, arrival form, balance link)
    expect((await db().contact.findFirstOrThrow({ where: { bookings: { some: { id: next.id } } }, select: { authUserId: true } })).authUserId).not.toBeNull();
    expect(next.bookingUnits[0].unit.name).toBe("Papa's Villa");
    expect(next.bookingUnits[0].resourceClaims.length).toBeGreaterThan(0);
    // the advance: guest advances up, opening balance equity down; no money account touched
    const lines = await db().journalLine.findMany({ where: { bookingId: next.id }, select: { debitPaise: true, creditPaise: true, account: { select: { systemKey: true } } } });
    expect(lines.map((l) => [l.account.systemKey, l.debitPaise, l.creditPaise]).sort()).toEqual([["guest_advances", 0, 1500000], ["opening_equity", 1500000, 0]]);
    expect(Number(books1.d) - Number(books0.d)).toBe(1500000);
    // the kitchen sees the meals (MAP: breakfast + dinner)
    expect(await db().mealService.count({ where: { bookingId: next.id } })).toBeGreaterThanOrEqual(5);
    // the bill: total with GST taken out at 5%
    const bill = await db().folioLine.findFirstOrThrow({ where: { folio: { bookingId: next.id } }, select: { amountPaise: true, taxPaise: true } });
    expect(bill.amountPaise + bill.taxPaise).toBe(4830000);
    expect(bill.taxPaise).toBe(230000);

    const off = await db().booking.findFirstOrThrow({ where: { originalRef: `OLD-${u}-5` }, select: { status: true, bookingUnits: { select: { resourceClaims: { where: { active: true }, select: { id: true } } } } } });
    expect(off.status).toBe("CANCELLED");
    expect(off.bookingUnits[0].resourceClaims).toHaveLength(0);

    // importing again: refs already here, and the villa's dates are now taken
    const again = await stage("BOOKINGS", csv([H, [`OLD-${u}-2`, "Vikram Sen", `95${u}44`, "Papa's Villa", "2041-03-10", "2041-03-13", 4, "", "48300", "", "", "", "", "", ""], [`NEW-${u}`, "Someone", `90${u}99`, "Entire Farm", "2041-03-11", "2041-03-12", 6, "", "50000", "", "", "", "", "", ""]]));
    expect(again.preview.rows.map((r) => r.status)).toEqual(["DUPLICATE_CANDIDATE", "INVALID"]);
    expect(again.preview.rows[1].errors[0]).toMatch(/already booked or blocked/);
  });
});

describe("opening balances", () => {
  it("must balance, post once, and use the chart", async () => {
    const accounts = await db().ledgerAccount.findMany({ where: { legalEntityId: (await db().property.findUniqueOrThrow({ where: { id: seed().propertyId }, select: { legalEntityId: true } })).legalEntityId }, select: { code: true, name: true, systemKey: true } });
    const code = (k: string) => accounts.find((a) => a.systemKey === k)!.code;
    const name = (k: string) => accounts.find((a) => a.systemKey === k)!.name;
    const bad = await stage("OPENING_BALANCES", csv([["Account", "Debit", "Credit"], [code("bank_hdfc"), "100000", ""], [name("capital"), "", "90000"], ["Petty cash tin", "500", ""]]));
    expect(bad.preview.rows[2].status).toBe("INVALID");
    expect(bad.preview.batchErrors.join(" ")).toMatch(/differ by ₹/);
    await expect(commitImport.as(bad.owner, bad.batchId)).rejects.toThrow();
    await discardImport.as(bad.owner, bad.batchId);

    const good = await stage("OPENING_BALANCES", csv([["Ledger", "Dr", "Cr", "Narration"], [code("bank_hdfc"), "1,00,000", "", "per statement"], [code("cash_owner"), "5000", "", ""], [name("capital"), "", "1,05,000", ""]]));
    expect(good.preview.batchErrors).toEqual([]);
    expect(good.preview.opening).toEqual({ debit: 10500000, credit: 10500000 });
    expect(await commitImport.as(good.owner, good.batchId)).toEqual({ imported: 3, skipped: 0 });
    const je = await db().journalEntry.findFirstOrThrow({ where: { sourceType: "OPENING_BALANCE", memo: { startsWith: "Opening balances" } }, select: { effectiveDate: true, journalLines: { select: { debitPaise: true, creditPaise: true } } } });
    expect(je.effectiveDate.toISOString().slice(0, 10)).toBe("2039-12-31");
    expect(je.journalLines.reduce((s, l) => s + l.debitPaise - l.creditPaise, 0)).toBe(0);

    const twice = await stage("OPENING_BALANCES", csv([["Account", "Debit", "Credit"], [code("bank_hdfc"), "1", ""], [name("capital"), "", "1"]]));
    expect(twice.preview.batchErrors.join(" ")).toMatch(/already in the books/);
  });
});
