import Link from "next/link";
import { Logo } from "./site-header";
import { t } from "@/lib/content/labels";
import type { SiteData } from "@/server/site/content";
import { clock, NAV, whatsappHref } from "./links";

export function SiteFooter({ data }: { data: SiteData }) {
  const p = data.property;
  const s = data.settings;
  const confirmed = p.city !== "To be confirmed";
  return (
    <footer className="bg-canopy text-ivory/85">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:px-8 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="space-y-3">
          <Logo name={p.name} logo={data.settings.logoDark ?? data.settings.logo} className="text-3xl text-ivory" />
          {s.tagline ? <p>{s.tagline}</p> : null}
          {confirmed ? <address className="not-italic">{[p.addressLine1, p.addressLine2, `${p.city}, ${p.state} ${p.pincode}`].filter(Boolean).join(", ")}</address> : null}
          <p>Check in from {clock(p.checkInTime)}, check out by {clock(p.checkOutTime)}.</p>
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-x-6 gap-y-2 text-[15px]">
          {NAV.map((n) => <Link key={n.href} href={n.href} className="hover:text-ivory hover:underline">{t(data.labels, n.key)}</Link>)}
          <Link href="/faqs" className="hover:text-ivory hover:underline">FAQs</Link>
          <Link href="/house-rules" className="hover:text-ivory hover:underline">House rules</Link>
          <Link href="/cancellation-policy" className="hover:text-ivory hover:underline">Cancellation policy</Link>
          <Link href="/refund-policy" className="hover:text-ivory hover:underline">Refund policy</Link>
          <Link href="/terms" className="hover:text-ivory hover:underline">Terms</Link>
          <Link href="/privacy" className="hover:text-ivory hover:underline">Privacy</Link>
          <Link href="/guest/login" className="hover:text-ivory hover:underline">My booking</Link>
        </nav>
        <div className="space-y-2 text-[15px]">
          {s.whatsappE164 ? <a className="block hover:text-ivory hover:underline" href={whatsappHref(s.whatsappE164, s.whatsappMessage)}>WhatsApp us</a> : null}
          {!p.phone.includes("0000000000") ? <a className="block hover:text-ivory hover:underline" href={`tel:${p.phone}`}>Call {p.phone}</a> : null}
          {!p.email.endsWith(".test") ? <a className="block hover:text-ivory hover:underline" href={`mailto:${p.email}`}>{p.email}</a> : null}
          {s.instagramHandle ? <a className="block hover:text-ivory hover:underline" href={`https://instagram.com/${s.instagramHandle}`}>Instagram @{s.instagramHandle}</a> : null}
          <Link href="/login" className="block pt-4 text-xs text-ivory/75 hover:text-ivory">Staff sign-in</Link>
        </div>
      </div>
    </footer>
  );
}
