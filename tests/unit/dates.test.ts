import { describe, expect, it } from "vitest";
import {
  addDays,
  fiscalYear,
  formatDate,
  localDate,
  nightsBetween,
  startOfLocalDay,
  stayTimes,
  todayLocal,
  tzOffsetMinutes,
  yymm,
  zonedToInstant,
} from "@/lib/format/dates";

describe("IST conversions", () => {
  it("IST is UTC+05:30", () => {
    expect(tzOffsetMinutes(new Date("2026-11-18T00:00:00Z"), "Asia/Kolkata")).toBe(330);
  });

  it("converts local wall time to the right instant", () => {
    expect(zonedToInstant("2026-12-20", "12:30").toISOString()).toBe("2026-12-20T07:00:00.000Z");
    expect(zonedToInstant("2026-12-22", "10:30").toISOString()).toBe("2026-12-22T05:00:00.000Z");
  });

  it("finds the IST calendar date of an instant across UTC midnight", () => {
    expect(localDate(new Date("2026-11-18T18:29:59Z"))).toBe("2026-11-18");
    expect(localDate(new Date("2026-11-18T18:30:00Z"))).toBe("2026-11-19"); // IST midnight
    expect(todayLocal("Asia/Kolkata", new Date("2026-12-31T19:00:00Z"))).toBe("2027-01-01");
    expect(startOfLocalDay("2027-01-01").toISOString()).toBe("2026-12-31T18:30:00.000Z");
  });

  it("handles DST zones for future properties", () => {
    // London switches to BST on 29 Mar 2026
    expect(zonedToInstant("2026-03-28", "12:00", "Europe/London").toISOString()).toBe("2026-03-28T12:00:00.000Z");
    expect(zonedToInstant("2026-03-30", "12:00", "Europe/London").toISOString()).toBe("2026-03-30T11:00:00.000Z");
  });

  it("validates input", () => {
    expect(() => zonedToInstant("2026-02-30", "10:00")).toThrow(RangeError);
    expect(() => zonedToInstant("2026-02-10", "25:00")).toThrow(RangeError);
    expect(() => addDays("18-11-2026", 1)).toThrow(RangeError);
  });
});

describe("calendar helpers", () => {
  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("counts nights", () => {
    expect(nightsBetween("2026-12-20", "2026-12-22")).toBe(2);
    expect(nightsBetween("2026-12-31", "2027-01-01")).toBe(1);
  });

  it("formats YYMM and financial years", () => {
    expect(yymm(new Date("2026-11-30T19:00:00Z"))).toBe("2612"); // already 1 Dec in IST
    expect(fiscalYear("2027-03-31")).toBe("2026-27");
    expect(fiscalYear("2027-04-01")).toBe("2027-28");
    expect(formatDate("2026-11-18")).toBe("18 Nov 2026");
  });
});

describe("stayTimes", () => {
  const opts = { checkInTime: "12:30", checkOutTime: "10:30", bufferMinutes: 120 };
  it("adds the turnover buffer after checkout", () => {
    const t = stayTimes("2026-12-20", "2026-12-22", opts);
    expect(t.startAt.toISOString()).toBe("2026-12-20T07:00:00.000Z");
    expect(t.endAt.toISOString()).toBe("2026-12-22T05:00:00.000Z");
    expect(t.blockedUntil.toISOString()).toBe("2026-12-22T07:00:00.000Z");
  });
  it("back-to-back stays touch exactly: 10:30 + 2h = next 12:30 check-in", () => {
    const a = stayTimes("2026-12-20", "2026-12-22", opts);
    const b = stayTimes("2026-12-22", "2026-12-24", opts);
    expect(a.blockedUntil.getTime()).toBe(b.startAt.getTime());
  });
  it("rejects zero-night stays", () => {
    expect(() => stayTimes("2026-12-20", "2026-12-20", opts)).toThrow(RangeError);
  });
});
