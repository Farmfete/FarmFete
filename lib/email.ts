import { niceDate } from "./dates.ts"; import { rs } from "./money.ts"; import { HOME_NAME, type Home } from "./config.ts"; import { getConfig, getContent } from "./settings.ts";
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** Never throws: a failed email must not undo a paid booking. */
export async function sendEmail(to: string | null | undefined, subject: string, lines: string[]) {
  if (!to || !process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return false;
  try {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(10000), headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to, subject, text: lines.join("\n"), html: `<div style="font:16px/1.6 sans-serif;color:#26231A">${lines.map((l) => `<p>${esc(l)}</p>`).join("")}</div>` }) });
    if (!r.ok) console.error("email failed", r.status, await r.text());
    return r.ok;
  } catch (e) { console.error("email failed", e); return false; }
}
export async function sendConfirmation(b: any, paid: number) {
  const [c, cfg] = await Promise.all([getContent(), getConfig()]);
  const url = `${process.env.SITE_URL ?? "https://farmfete.in"}/booking/${b.token}`;
  const stay = `${HOME_NAME[b.home as Home]}, ${niceDate(b.check_in)} to ${niceDate(b.check_out)}`;
  await Promise.all([
    sendEmail(b.email, `Your FarmFete booking ${b.code} is confirmed`, [`Hello ${b.name},`, `Your stay is confirmed: ${stay}.`, `Paid: ${rs(paid)}. Balance at check-in: ${rs(Math.max(0, b.total_paise - paid))}.`, "Check-in is from 12:30 pm and check-out is by 10:30 am. Breakfast is on us.", `See your booking, or add lunch, high tea and dinner: ${url}`, `Questions? Call or WhatsApp ${c.phone}.`]),
    sendEmail(cfg.notifyEmail, `New booking ${b.code}: ${stay}`, [`${b.name}, ${b.phone}`, stay, `${b.adults} adults, ${b.children} children, ${b.infants} under 5`, `Paid ${rs(paid)} of ${rs(b.total_paise)}`]),
  ]);
}
