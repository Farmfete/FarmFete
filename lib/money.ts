// Money is whole paise everywhere; only screens show rupees.
export const rs = (paise: number) => { const n = Math.abs(paise) / 100; return (paise < 0 ? "−" : "") + "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }); };
export const toPaise = (v: unknown) => { const n = Number(String(v ?? "").replace(/[₹,\s]/g, "")); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
/** Splits a GST-inclusive amount. */
export const splitGst = (gross: number, pct: number) => { const taxable = Math.round((gross * 100) / (100 + pct)); const gst = gross - taxable, cgst = Math.floor(gst / 2); return { taxable, gst, cgst, sgst: gst - cgst }; };
