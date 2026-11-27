import { describe, expect, it } from "vitest";
import { formatINR, groupIndian, paiseToRupeeString, paiseToRupees, rupeesToPaise, taxPaise } from "@/lib/format/money";

describe("formatINR", () => {
  it.each([
    [0, "₹0"],
    [100, "₹1"],
    [12345, "₹123.45"],
    [500000, "₹5,000"],
    [12345678, "₹1,23,456.78"],
    [10000000000, "₹10,00,00,000"],
    [-250050, "-₹2,500.50"],
    [5, "₹0.05"],
  ])("formats %i paise as %s", (paise, expected) => {
    expect(formatINR(paise)).toBe(expected);
  });

  it("can force two decimals or round to whole rupees", () => {
    expect(formatINR(500000, { decimals: 2 })).toBe("₹5,000.00");
    expect(formatINR(12350, { decimals: 0 })).toBe("₹124"); // half-up
    expect(formatINR(12349, { decimals: 0 })).toBe("₹123");
    expect(formatINR(12345678, { symbol: false })).toBe("1,23,456.78");
  });

  it("rejects non-integer paise", () => {
    expect(() => formatINR(1.5)).toThrow(RangeError);
    expect(() => formatINR(Number.NaN)).toThrow(RangeError);
  });

  it("groups digits the Indian way", () => {
    expect(groupIndian("1")).toBe("1");
    expect(groupIndian("1234")).toBe("1,234");
    expect(groupIndian("123456")).toBe("1,23,456");
    expect(groupIndian("1234567")).toBe("12,34,567");
  });
});

describe("paise <-> rupees", () => {
  it.each([
    ["123.45", 12345],
    ["123.4", 12340],
    ["1,23,456.78", 12345678],
    ["₹500", 50000],
    ["  42 ", 4200],
    ["0.05", 5],
    ["-10.5", -1050],
  ])("parses %s", (input, paise) => {
    expect(rupeesToPaise(input)).toBe(paise);
  });

  it("parses numbers without float drift", () => {
    expect(rupeesToPaise(19.99)).toBe(1999); // 19.99 * 100 = 1998.9999999999998 in floats
    expect(rupeesToPaise(0.3)).toBe(30);
    expect(rupeesToPaise(1234)).toBe(123400);
  });

  it("refuses more than two decimals and junk", () => {
    expect(() => rupeesToPaise("1.005")).toThrow(RangeError);
    expect(() => rupeesToPaise(1.005)).toThrow(RangeError);
    expect(() => rupeesToPaise("")).toThrow(RangeError);
    expect(() => rupeesToPaise("abc")).toThrow(RangeError);
    expect(() => rupeesToPaise(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it("round-trips", () => {
    for (const p of [0, 1, 99, 100, 12345, 987654321, -4501]) {
      expect(rupeesToPaise(paiseToRupeeString(p))).toBe(p);
    }
    expect(paiseToRupeeString(5)).toBe("0.05");
    expect(paiseToRupees(12345)).toBe(123.45);
  });
});

describe("taxPaise", () => {
  it("computes basis-point tax rounded half-up to the paisa", () => {
    expect(taxPaise(1000000, 500)).toBe(50000); // 5% of ₹10,000
    expect(taxPaise(333, 500)).toBe(17); // 16.65 -> 17
    expect(taxPaise(330, 500)).toBe(17); // 16.5 -> 17
    expect(taxPaise(329, 500)).toBe(16);
    expect(taxPaise(-333, 500)).toBe(-17);
  });
});
