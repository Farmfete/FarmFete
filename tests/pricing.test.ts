import test from "node:test"; import assert from "node:assert/strict";
import { DEFAULT_CONFIG as C } from "../lib/config.ts"; import { cancelPercent, nightPrice, quote, type Rule } from "../lib/pricing.ts"; import { splitGst } from "../lib/money.ts";
const pct = (id: number, a: string, b: string, v: number): Rule => ({ id, name: "x" + id, date_from: a, date_to: b, home: "both", kind: "percent", level: null, value: v });
const R = [pct(1, "2026-12-24", "2026-12-25", 50), pct(2, "2026-12-30", "2026-12-30", 50), pct(3, "2026-12-31", "2026-12-31", 100), pct(4, "2027-01-01", "2027-01-01", 50)];
const p = (h: any, d: string, r = R) => { const n = nightPrice(h, d, C, r); return [n.room / 100, n.extra / 100]; };
test("regular weekday and weekend rates", () => {
  assert.deepEqual(p("papa", "2027-01-05"), [17425, 1500]); assert.deepEqual(p("nest", "2027-01-05"), [10625, 1500]); assert.deepEqual(p("farm", "2027-01-05"), [25245, 1350]);
  assert.deepEqual(p("papa", "2027-01-09"), [20500, 1500]); assert.deepEqual(p("papa", "2027-01-10"), [20500, 1500]); assert.deepEqual(p("farm", "2027-01-09"), [29700, 1350]); assert.deepEqual(p("papa", "2027-01-08"), [17425, 1500]);
});
test("holiday surcharges as agreed", () => {
  for (const d of ["2026-12-24", "2026-12-25", "2026-12-30", "2027-01-01"]) { assert.deepEqual(p("papa", d), [26138, 2250]); assert.deepEqual(p("nest", d), [15938, 2250]); assert.deepEqual(p("farm", d), [37868, 2025]); }
  assert.deepEqual(p("papa", "2026-12-31"), [34850, 3000]); assert.deepEqual(p("nest", "2026-12-31"), [21250, 3000]); assert.deepEqual(p("farm", "2026-12-31"), [50490, 2700]);
});
test("levels, fixed prices, discounts, newest rule wins", () => {
  const level: Rule = { id: 9, name: "peak", date_from: "2027-02-01", date_to: "2027-02-28", home: "both", kind: "level", level: "peak", value: null };
  assert.deepEqual(p("farm", "2027-02-06", [level]), [39600, 1350]);
  assert.deepEqual(p("papa", "2027-02-02", [level, pct(10, "2027-02-02", "2027-02-02", -10)]), [21038, 1350]);
  assert.deepEqual(p("papa", "2027-02-02", [pct(11, "2027-02-02", "2027-02-02", 20), pct(12, "2027-02-02", "2027-02-02", -10)]), [15683, 1350]);
  assert.deepEqual(p("nest", "2027-02-02", [{ ...level, id: 13, kind: "price", level: null, value: 9000 }]), [9000, 1500]);
  assert.deepEqual(p("nest", "2027-02-02", [{ ...level, id: 14, kind: "amount", level: null, value: 2000, home: "papa" }]), [10625, 1500]);
});
test("a stay across New Year with extra guests", () => {
  const q = quote({ home: "papa", checkIn: "2026-12-30", checkOut: "2027-01-02", adults: 6, children: 2 }, C, R);
  assert.equal(q.extraGuests, 2); assert.equal(q.totalPaise, (26138 + 34850 + 26138 + 2 * (2250 + 3000 + 2250)) * 100); assert.equal(q.advancePaise, q.totalPaise / 2);
  assert.equal(quote({ home: "farm", checkIn: "2027-01-05", checkOut: "2027-01-06", adults: 8, children: 0 }, C, R).extraGuests, 0);
});
test("GST comes out of the price and always adds back", () => { const s = splitGst(1742500, 5); assert.equal(s.taxable, 1659524); assert.equal(s.taxable + s.cgst + s.sgst, 1742500); });
test("cancellation terms", () => {
  const at = (h: number) => cancelPercent("2027-03-01", Date.parse("2027-03-01T12:30:00+05:30") - h * 3600e3);
  assert.deepEqual([at(47), at(49), at(6.9 * 24), at(7.1 * 24), at(13.9 * 24), at(14.1 * 24)], [100, 50, 50, 35, 35, 10]);
});
