/** Indian business identifiers used on invoices (GST details, bank/UPI). */

const GST_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_RE = /^(\d{2})([A-Z]{5}\d{4}[A-Z])([1-9A-Z])Z([0-9A-Z])$/;

/** GSTIN check character (15th) computed from the first 14 (mod-36 Luhn variant). */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = GST_CHARS.indexOf(first14[i]);
    if (v < 0) throw new RangeError(`invalid GSTIN character ${first14[i]}`);
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return GST_CHARS[(36 - (sum % 36)) % 36];
}

export type GstinCheck = { ok: true; stateCode: string; pan: string } | { ok: false; reason: string };

/** Validates format, state code and checksum. 27AAPFU0939F1ZV -> ok, state 27. */
export function validateGstin(input: string): GstinCheck {
  const g = input.trim().toUpperCase();
  const m = g.match(GSTIN_RE);
  if (!m) return { ok: false, reason: "A GSTIN is 15 characters: 2-digit state code, 10-character PAN, entity number, Z, check character." };
  const state = Number(m[1]);
  if (state < 1 || (state > 38 && state !== 97 && state !== 99)) return { ok: false, reason: `${m[1]} is not a valid GST state code.` };
  if (gstinCheckChar(g.slice(0, 14)) !== g[14]) return { ok: false, reason: "The last character doesn't match the GSTIN checksum. Check for a typo." };
  return { ok: true, stateCode: m[1], pan: m[2] };
}

/** IFSC: 4 letters (bank), 0, 6 alphanumerics (branch). */
export function isIfsc(input: string): boolean {
  return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(input.trim().toUpperCase());
}

/** UPI VPA: handle@provider. */
export function isUpiId(input: string): boolean {
  return /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/.test(input.trim());
}

/** Indian bank account numbers are 9–18 digits. */
export function isBankAccountNumber(input: string): boolean {
  return /^\d{9,18}$/.test(input.replace(/\s/g, ""));
}

export function isPincode(input: string): boolean {
  return /^[1-9]\d{5}$/.test(input.trim());
}

/** Show only the last 4 digits of an account number. */
export function maskAccount(num: string): string {
  const d = num.replace(/\s/g, "");
  return d.length <= 4 ? d : `${"•".repeat(Math.min(8, d.length - 4))}${d.slice(-4)}`;
}
