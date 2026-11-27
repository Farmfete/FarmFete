/**
 * Reliability: the Owner's weekly Excel copy (all sheets, once a week, Monday morning IST),
 * and the health check the uptime monitor calls.
 */
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { runWeeklyExport, weekOf } from "@/jobs/weekly-export";
import { setChannelsForTests, type EmailMessage } from "@/server/notify/channels";
import { GET as health } from "@/app/api/health/route";
import { db, seed } from "../support/actors";

describe("weekly Excel export to the Owner", () => {
  it("weekOf gives the IST Monday", () => {
    expect(weekOf(new Date("2031-03-05T10:00:00+05:30"))).toBe("2031-03-03"); // Wednesday
    expect(weekOf(new Date("2031-03-03T00:10:00+05:30"))).toBe("2031-03-03"); // Monday just after midnight IST (Sunday in UTC)
    expect(weekOf(new Date("2031-03-09T23:00:00+05:30"))).toBe("2031-03-03"); // Sunday
  });

  it("goes out Monday morning with every sheet, once", async () => {
    const sent: EmailMessage[] = [];
    setChannelsForTests({ email: { provider: "test", send: async (m) => { sent.push(m); return { provider: "test", id: `e${sent.length}` }; } } });
    try {
      expect((await runWeeklyExport(new Date("2031-03-03T06:00:00+05:30"))).sent).toBe(0); // before 7 am
      expect((await runWeeklyExport(new Date("2031-03-04T09:00:00+05:30"))).sent).toBe(0); // Tuesday
      expect((await runWeeklyExport(new Date("2031-03-03T07:30:00+05:30"))).sent).toBe(1);
      expect((await runWeeklyExport(new Date("2031-03-03T08:30:00+05:30"))).sent).toBe(0); // already sent this week
      expect(sent).toHaveLength(1);
      expect(sent[0].to).toBe((await db().user.findUniqueOrThrow({ where: { id: seed().staff.owner.userId }, select: { email: true } })).email);
      const a = sent[0].attachments![0];
      expect(a.filename).toBe("farmfete-export-2031-03-03.xlsx");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(Buffer.from(a.content) as never);
      const names = wb.worksheets.map((w) => w.name);
      for (const n of ["Trial balance", "Profit and loss", "Bookings", "Clients", "Queries", "Payments received", "Expenses", "Journal"]) expect(names.some((x) => x.startsWith(n.slice(0, 20)))).toBe(true);
      const bookings = wb.worksheets.find((w) => w.name.startsWith("Bookings"))!;
      expect(bookings.rowCount).toBeGreaterThan(await db().booking.count({ where: { organizationId: seed().organizationId } }));
      expect(await db().reportDispatch.findFirst({ where: { kind: "weekly_export", period: "2031-03-03", sentAt: { not: null } } })).toBeTruthy();
    } finally {
      setChannelsForTests(null);
    }
  });
});

describe("health check", () => {
  it("reports the database is reachable", async () => {
    const r = await health();
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, db: "ok" });
  });
});
