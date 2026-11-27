/**
 * Phone normaliser. Stores numbers as E.164 ("+919876543210"), the format WhatsApp,
 * Supabase phone OTP and the Contact unique key all use.
 */

export type NormalisedPhone = {
  e164: string;
  countryCode: string; // "91"
  national: string; // "9876543210"
  isIndianMobile: boolean;
};

const IN_MOBILE = /^[6-9]\d{9}$/;
const IN_LANDLINE = /^[2-5]\d{9}$/; // STD code + number, 10 digits without the trunk 0

/**
 * Accepts "+91 98765 43210", "098765-43210", "919876543210", "(0)98765 43210",
 * "0091 98765 43210", "+44 20 7946 0958". Returns null when the input isn't a usable number.
 * Numbers without a country code are treated as Indian.
 */
export function normalisePhone(input: string | null | undefined): NormalisedPhone | null {
  if (!input) return null;
  let s = input.trim().replace(/\(0\)/g, "").replace(/[\s\-().]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  if (!/^\+?\d+$/.test(s)) return null;

  if (s.startsWith("+")) {
    const digits = s.slice(1);
    if (digits.startsWith("91")) return indian(digits.slice(2));
    if (digits.length < 8 || digits.length > 15 || digits.startsWith("0")) return null;
    // Foreign number: we don't know its country-code length, so keep E.164 as given.
    return { e164: "+" + digits, countryCode: "", national: digits, isIndianMobile: false };
  }
  if (s.length === 11 && s.startsWith("0")) return indian(s.slice(1));
  if (s.length === 12 && s.startsWith("91")) return indian(s.slice(2));
  if (s.length === 10) return indian(s);
  return null;
}

function indian(national: string): NormalisedPhone | null {
  if (IN_MOBILE.test(national)) return { e164: "+91" + national, countryCode: "91", national, isIndianMobile: true };
  if (IN_LANDLINE.test(national)) return { e164: "+91" + national, countryCode: "91", national, isIndianMobile: false };
  return null;
}

/** Convenience: E.164 string or null. */
export function toE164(input: string | null | undefined): string | null {
  return normalisePhone(input)?.e164 ?? null;
}

/** Display "+91 98765 43210" for Indian mobiles; E.164 otherwise. */
export function formatPhone(e164: string): string {
  const n = normalisePhone(e164);
  if (n?.isIndianMobile) return `+91 ${n.national.slice(0, 5)} ${n.national.slice(5)}`;
  return n?.e164 ?? e164;
}
