/**
 * Error reports never carry guests' personal data: cookies, auth headers, query strings and
 * request bodies are dropped; phone numbers, emails and long digit runs (IDs, UPI refs) in
 * messages are masked.
 */
type Ev = { request?: { cookies?: unknown; headers?: Record<string, string>; data?: unknown; query_string?: unknown; url?: string }; user?: unknown; message?: string; exception?: { values?: { value?: string }[] }; breadcrumbs?: { message?: string; data?: unknown }[] };

export const mask = (s: string) => s
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
  .replace(/\+?\d[\d\s-]{8,}\d/g, "[number]");

export function scrubEvent<T>(event: T): T {
  const e = event as unknown as Ev;
  if (e.request) {
    delete e.request.cookies;
    delete e.request.data;
    delete e.request.query_string;
    if (e.request.headers) for (const h of Object.keys(e.request.headers)) if (/cookie|authorization|x-razorpay-signature/i.test(h)) delete e.request.headers[h];
    if (e.request.url) e.request.url = e.request.url.split("?")[0];
  }
  delete e.user;
  if (e.message) e.message = mask(e.message);
  for (const v of e.exception?.values ?? []) if (v.value) v.value = mask(v.value);
  for (const b of e.breadcrumbs ?? []) { if (b.message) b.message = mask(b.message); delete b.data; }
  return event;
}
