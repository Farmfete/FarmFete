import { describe, expect, it } from "vitest";
import { bookingSequenceKey, formatBookingCode, parseBookingCode } from "@/lib/format/booking-code";

describe("booking codes FF-YYMM-###", () => {
  it("formats with a zero-padded 3-digit counter", () => {
    expect(formatBookingCode("FF", "2611", 1)).toBe("FF-2611-001");
    expect(formatBookingCode("FF", "2701", 42)).toBe("FF-2701-042");
    expect(formatBookingCode("FF", "2612", 999)).toBe("FF-2612-999");
  });
  it("widens instead of wrapping after 999", () => {
    expect(formatBookingCode("FF", "2612", 1000)).toBe("FF-2612-1000");
  });
  it("validates parts", () => {
    expect(() => formatBookingCode("ff", "2611", 1)).toThrow(RangeError);
    expect(() => formatBookingCode("FF", "2613", 1)).toThrow(RangeError);
    expect(() => formatBookingCode("FF", "2611", 0)).toThrow(RangeError);
  });
  it("parses back", () => {
    expect(parseBookingCode("FF-2611-007")).toEqual({ prefix: "FF", year: 2026, month: 11, seq: 7 });
    expect(parseBookingCode("ff-2611-007")?.seq).toBe(7);
    expect(parseBookingCode("FF-2613-007")).toBeNull();
    expect(parseBookingCode("FF-26-00042")).toBeNull();
  });
  it("builds per-property monthly counter keys", () => {
    expect(bookingSequenceKey("p1", "2611")).toBe("booking:p1:2611");
  });
});
