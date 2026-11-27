import { describe, expect, it } from "vitest";
import { parseIcal, serializeIcal } from "@/lib/ical";
import { claimDates, claimIsLive, overlaps, stateOfClaim, stronger } from "@/lib/availability/states";
import { stayTimes, zonedToInstant } from "@/lib/format/dates";

// Shapes taken from real OTA exports: Airbnb (all-day, "Reserved"/"Not available"),
// Booking.com (folded lines, CLOSED summary), and a timed event.
const AIRBNB = [
  "BEGIN:VCALENDAR", "PRODID:-//Airbnb Inc//Hosting Calendar 1.0//EN", "VERSION:2.0",
  "BEGIN:VEVENT", "DTEND;VALUE=DATE:20261224", "DTSTART;VALUE=DATE:20261220",
  "UID:1418fb94e984-0bd8a5b0b7f1c8d1@airbnb.com", "SUMMARY:Reserved", "END:VEVENT",
  "BEGIN:VEVENT", "DTEND;VALUE=DATE:20270103", "DTSTART;VALUE=DATE:20270101",
  "UID:7f3d2b-blocked@airbnb.com", "SUMMARY:Airbnb (Not available)", "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const BOOKING_COM = [
  "BEGIN:VCALENDAR", "VERSION:2.0",
  "BEGIN:VEVENT", "UID:a9c8b7e6d5f4e3d2c1b0a9876543210fedcba9876543210@booking.c",
  " om", "DTSTART;VALUE=DATE:20261226", "DTEND;VALUE=DATE:20261228", "SUMMARY:CLOSED - Not available", "END:VEVENT",
  "BEGIN:VEVENT", "UID:timed-1", "DTSTART:20261230T063000Z", "DTEND:20261230T123000Z", "SUMMARY:Event", "STATUS:CANCELLED", "END:VEVENT",
  "BEGIN:VEVENT", "UID:single-day", "DTSTART;VALUE=DATE:20261231", "SUMMARY:One day", "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("parseIcal", () => {
  it("reads Airbnb all-day reservations and blocks", () => {
    const ev = parseIcal(AIRBNB);
    expect(ev).toHaveLength(2);
    expect(ev[0]).toEqual({ uid: "1418fb94e984-0bd8a5b0b7f1c8d1@airbnb.com", start: { date: "2026-12-20" }, end: { date: "2026-12-24" }, summary: "Reserved" });
  });
  it("unfolds long lines, reads timed and cancelled events, defaults DTEND", () => {
    const ev = parseIcal(BOOKING_COM);
    expect(ev[0].uid).toBe("a9c8b7e6d5f4e3d2c1b0a9876543210fedcba9876543210@booking.com");
    expect(ev[1]).toMatchObject({ start: { instant: "2026-12-30T06:30:00Z" }, cancelled: true });
    expect(ev[2]).toMatchObject({ start: { date: "2026-12-31" }, end: { date: "2027-01-01" } });
  });
  it("ignores garbage", () => {
    expect(parseIcal("not a calendar")).toEqual([]);
    expect(parseIcal("BEGIN:VEVENT\nSUMMARY:no uid\nEND:VEVENT")).toEqual([]);
  });
});

describe("serializeIcal", () => {
  const text = serializeIcal({
    name: "FarmFete — The Nest",
    now: new Date("2026-11-18T10:00:00Z"),
    events: [{ uid: "b1@farmfete", startDate: "2026-12-20", endDate: "2026-12-22", summary: "Not available" }],
  });
  it("produces CRLF all-day events without guest data", () => {
    expect(text).toContain("DTSTART;VALUE=DATE:20261220\r\nDTEND;VALUE=DATE:20261222\r\n");
    expect(text).toContain("DTSTAMP:20261118T100000Z");
    expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
  it("round-trips through the parser", () => {
    expect(parseIcal(text)).toEqual([{ uid: "b1@farmfete", start: { date: "2026-12-20" }, end: { date: "2026-12-22" }, summary: "Not available" }]);
  });
  it("folds long lines at 75 octets", () => {
    const long = serializeIcal({ name: "x".repeat(200), events: [] });
    for (const line of long.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(parseIcal(long)).toEqual([]);
  });
});

describe("availability states", () => {
  const tz = "Asia/Kolkata";
  it("maps claim kinds to the four states", () => {
    expect(stateOfClaim("BOOKING")).toBe("confirmed");
    expect(stateOfClaim("MANUAL_HOLD")).toBe("held");
    expect(stateOfClaim("CHECKOUT_HOLD")).toBe("held");
    expect(stateOfClaim("MAINTENANCE")).toBe("blocked");
    expect(stateOfClaim("OWNER_BLOCK")).toBe("blocked");
    expect(stateOfClaim("CHANNEL")).toBe("blocked");
    expect(stronger("held", "confirmed")).toBe("confirmed");
    expect(stronger("blocked", "free")).toBe("blocked");
  });
  it("a stay occupies its nights, not its checkout date", () => {
    const t = stayTimes("2026-12-20", "2026-12-22", { checkInTime: "12:30", checkOutTime: "10:30", bufferMinutes: 120 });
    expect(claimDates(t, tz)).toEqual(["2026-12-20", "2026-12-21"]);
  });
  it("a same-day event occupies that date", () => {
    expect(claimDates({ startAt: zonedToInstant("2026-12-25", "10:00"), endAt: zonedToInstant("2026-12-25", "18:00") }, tz)).toEqual(["2026-12-25"]);
  });
  it("expired holds are not live", () => {
    const now = new Date("2026-11-18T10:00:00Z");
    expect(claimIsLive({ active: true, holdExpiresAt: new Date("2026-11-18T09:59:59Z") }, now)).toBe(false);
    expect(claimIsLive({ active: true, holdExpiresAt: new Date("2026-11-18T10:15:00Z") }, now)).toBe(true);
    expect(claimIsLive({ active: true, holdExpiresAt: null }, now)).toBe(true);
    expect(claimIsLive({ active: false, holdExpiresAt: null }, now)).toBe(false);
  });
  it("half-open overlap matches the database rule", () => {
    const a = { start: new Date(0), end: new Date(10) };
    expect(overlaps(a, { start: new Date(10), end: new Date(20) })).toBe(false);
    expect(overlaps(a, { start: new Date(9), end: new Date(20) })).toBe(true);
  });
});
