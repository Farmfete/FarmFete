/**
 * Money is stored and computed as integer paise (₹1 = 100 paise). These helpers convert
 * at the edges (input forms, display) without ever doing float arithmetic on amounts.
 */

const assertPaise = (paise: number) => {
  if (!Number.isSafeInteger(paise)) throw new RangeError(`paise must be a safe integer, got ${paise}`);
};

/** Groups digits the Indian way: 1234567 -> "12,34,567". */
export function groupIndian(digits: string): string {
  if (!/^\d+$/.test(digits)) throw new RangeError(`not a digit string: ${digits}`);
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + last3;
}

export type FormatINROptions = {
  /** "auto" (default) hides .00 on whole rupees; 2 always shows paise; 0 rounds half-up to whole rupees. */
  decimals?: "auto" | 0 | 2;
  /** Prefix with ₹ (default true). */
  symbol?: boolean;
};

/** formatINR(12345678) -> "₹1,23,456.78"; formatINR(500000) -> "₹5,000". */
export function formatINR(paise: number, opts: FormatINROptions = {}): string {
  assertPaise(paise);
  const { decimals = "auto", symbol = true } = opts;
  const negative = paise < 0;
  let abs = Math.abs(paise);
  if (decimals === 0) abs = Math.floor((abs + 50) / 100) * 100; // round half-up to rupees
  const rupees = Math.floor(abs / 100);
  const p = abs % 100;
  const showPaise = decimals === 2 || (decimals === "auto" && p !== 0);
  const body = groupIndian(String(rupees)) + (showPaise ? "." + String(p).padStart(2, "0") : "");
  return (negative ? "-" : "") + (symbol ? "₹" : "") + body;
}

/** Exact decimal string: paiseToRupeeString(12345) -> "123.45". */
export function paiseToRupeeString(paise: number): string {
  assertPaise(paise);
  const negative = paise < 0;
  const abs = Math.abs(paise);
  return `${negative ? "-" : ""}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** Number of rupees, for charts/inputs only. Never feed the result back into money maths. */
export function paiseToRupees(paise: number): number {
  assertPaise(paise);
  return paise / 100;
}

/**
 * Parses rupees into paise exactly. Accepts "1,23,456.7", "₹500", "  42 ", 99.99.
 * Throws on more than 2 decimal places, empty input, or non-numeric text.
 */
export function rupeesToPaise(input: string | number): number {
  let s: string;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) throw new RangeError(`not a finite amount: ${input}`);
    // Shortest round-trip representation avoids 0.1+0.2 style artefacts
    s = String(input);
    if (/e/i.test(s)) throw new RangeError(`amount out of range: ${input}`);
  } else {
    s = input.trim().replace(/^₹\s*/, "").replace(/,/g, "");
  }
  const m = s.match(/^(-)?(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) throw new RangeError(`not a rupee amount: "${input}"`);
  const [, neg, whole, frac = ""] = m;
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(paise)) throw new RangeError(`amount out of range: ${input}`);
  return neg ? -paise : paise;
}

/** Tax on a taxable amount in basis points, rounded half-up to the paisa (500 bp = 5%). */
export function taxPaise(taxablePaise: number, rateBp: number): number {
  assertPaise(taxablePaise);
  if (!Number.isInteger(rateBp) || rateBp < 0) throw new RangeError(`bad rate ${rateBp}`);
  const sign = taxablePaise < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(taxablePaise) * rateBp + 5_000) / 10_000);
}
