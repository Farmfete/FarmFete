import { describe, expect, it } from "vitest";
import { formatPhone, normalisePhone, toE164 } from "@/lib/format/phone";

describe("normalisePhone", () => {
  it.each([
    ["9876543210", "+919876543210"],
    ["+91 98765 43210", "+919876543210"],
    ["+91-98765-43210", "+919876543210"],
    ["098765 43210", "+919876543210"],
    ["919876543210", "+919876543210"],
    ["0091 98765 43210", "+919876543210"],
    ["+91 (0)98765 43210", "+919876543210"],
    ["(022) 2345 6789", "+912223456789"],
  ])("%s -> %s", (input, e164) => {
    expect(toE164(input)).toBe(e164);
  });

  it("flags Indian mobiles vs landlines", () => {
    expect(normalisePhone("9876543210")?.isIndianMobile).toBe(true);
    expect(normalisePhone("02223456789")?.isIndianMobile).toBe(false);
  });

  it("keeps foreign numbers in E.164", () => {
    expect(toE164("+44 20 7946 0958")).toBe("+442079460958");
    expect(toE164("001 415 555 2671")).toBe("+14155552671");
  });

  it.each(["", "   ", "12345", "98765", "1234567890", "+91 12345 67890", "abc", "+0123456789", null, undefined])(
    "rejects %s",
    (input) => {
      expect(normalisePhone(input as string)).toBeNull();
    },
  );

  it("formats for display", () => {
    expect(formatPhone("+919876543210")).toBe("+91 98765 43210");
    expect(formatPhone("+442079460958")).toBe("+442079460958");
  });
});
