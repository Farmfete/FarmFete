import { describe, expect, it } from "vitest";
import { gstinCheckChar, isBankAccountNumber, isIfsc, isPincode, isUpiId, maskAccount, validateGstin } from "@/lib/format/india";
import { googleMapsUrl, osmEmbedUrl, parseMapPin } from "@/lib/format/map";
import { addOnTotalPaise } from "@/lib/pricing/addons";

describe("GSTIN", () => {
  it("accepts valid GSTINs (published examples)", () => {
    expect(validateGstin("27AAPFU0939F1ZV")).toEqual({ ok: true, stateCode: "27", pan: "AAPFU0939F" });
    expect(validateGstin(" 29aagcb7383j1z4 ")).toMatchObject({ ok: true, stateCode: "29" });
  });
  it("computes the check character", () => {
    expect(gstinCheckChar("27AAPFU0939F1Z")).toBe("V");
  });
  it("rejects typos via the checksum", () => {
    const r = validateGstin("27AAPFU0939F1ZW");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/checksum/);
  });
  it("rejects bad format and state codes", () => {
    expect(validateGstin("27AAPFU0939F1Z").ok).toBe(false);
    expect(validateGstin("27AAPFU0939F1XV").ok).toBe(false); // 14th must be Z
    expect(validateGstin("00AAPFU0939F1ZV").ok).toBe(false);
  });
});

describe("bank & UPI", () => {
  it("IFSC", () => {
    expect(isIfsc("HDFC0001234")).toBe(true);
    expect(isIfsc("sbin0004567")).toBe(true);
    expect(isIfsc("HDFC1001234")).toBe(false); // 5th char must be 0
    expect(isIfsc("HDF0001234")).toBe(false);
  });
  it("UPI", () => {
    expect(isUpiId("farmfete@okhdfcbank")).toBe(true);
    expect(isUpiId("9876543210@ybl")).toBe(true);
    expect(isUpiId("farmfete")).toBe(false);
    expect(isUpiId("a@b")).toBe(false);
  });
  it("account numbers and pincodes", () => {
    expect(isBankAccountNumber("50100123456789")).toBe(true);
    expect(isBankAccountNumber("1234")).toBe(false);
    expect(maskAccount("50100123456789")).toBe("••••••••6789");
    expect(isPincode("410401")).toBe(true);
    expect(isPincode("041040")).toBe(false);
  });
});

describe("parseMapPin", () => {
  it.each([
    ["19.0760, 72.8777", { lat: 19.076, lng: 72.8777 }],
    ["https://www.google.com/maps/place/Lonavala/@18.7546,73.4062,14z", { lat: 18.7546, lng: 73.4062 }],
    ["https://www.google.com/maps?q=18.7546,73.4062", { lat: 18.7546, lng: 73.4062 }],
    ["https://maps.google.com/?ll=18.7546,73.4062&z=15", { lat: 18.7546, lng: 73.4062 }],
    ["https://www.openstreetmap.org/?mlat=18.7546&mlon=73.4062#map=15/18.75/73.40", { lat: 18.7546, lng: 73.4062 }],
    ["https://www.google.com/maps/place/X/@18.70,73.30,12z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d18.7546!4d73.4062", { lat: 18.7546, lng: 73.4062 }],
  ])("%s", (input, pin) => {
    expect(parseMapPin(input)).toEqual(pin);
  });
  it("rejects nonsense and short links", () => {
    expect(parseMapPin("https://maps.app.goo.gl/abc123")).toBeNull();
    expect(parseMapPin("91, 200")).toBeNull();
    expect(parseMapPin("0, 0")).toBeNull();
  });
  it("builds map URLs", () => {
    expect(osmEmbedUrl({ lat: 18.75, lng: 73.4 })).toContain("marker=18.75,73.4");
    expect(googleMapsUrl({ lat: 18.75, lng: 73.4 })).toBe("https://www.google.com/maps/search/?api=1&query=18.75,73.4");
  });
});

describe("add-on pricing", () => {
  const stay = { guests: 6, nights: 3 };
  it("per booking", () => expect(addOnTotalPaise({ priceType: "PER_BOOKING", pricePaise: 150000 }, stay)).toBe(150000));
  it("per person", () => expect(addOnTotalPaise({ priceType: "PER_PERSON", pricePaise: 50000 }, stay)).toBe(300000));
  it("per night", () => expect(addOnTotalPaise({ priceType: "PER_NIGHT", pricePaise: 80000 }, stay)).toBe(240000));
  it("quantity multiplies; a day event counts as one night", () => {
    expect(addOnTotalPaise({ priceType: "PER_BOOKING", pricePaise: 150000 }, { ...stay, quantity: 2 })).toBe(300000);
    expect(addOnTotalPaise({ priceType: "PER_NIGHT", pricePaise: 80000 }, { guests: 20, nights: 0 })).toBe(80000);
  });
  it("validates", () => {
    expect(() => addOnTotalPaise({ priceType: "PER_PERSON", pricePaise: 1 }, { guests: 0, nights: 1 })).toThrow(RangeError);
  });
});
