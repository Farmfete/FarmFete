/** Menu items; their text is editable (Admin → Website → Buttons & menu). */
export const NAV = [
  { href: "/stay", key: "nav.stay" },
  { href: "/experiences", key: "nav.experiences" },
  { href: "/events", key: "nav.events" },
  { href: "/gallery", key: "nav.gallery" },
  { href: "/reviews", key: "nav.reviews" },
  { href: "/location", key: "nav.location" },
  { href: "/contact", key: "nav.contact" },
] as const;

export function whatsappHref(e164: string, message: string) {
  return `https://wa.me/${e164.replace(/^\+/, "")}?text=${encodeURIComponent(message)}`;
}

export const inr = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;

/** "12:30" → "12:30 pm", "10:00" → "10 am" */
export function clock(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${suffix}`;
}
