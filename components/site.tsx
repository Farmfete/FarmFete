import Link from "next/link";
import { getContent } from "@/lib/settings"; import { showPhone, wa } from "@/lib/content"; import { Logo, Word } from "./brand"; import { WaButton } from "./wa";
const NAV = [["/#stays", "Stays"], ["/menu", "Food"], ["/events", "Events"], ["/gallery", "Gallery"], ["/visit", "Getting here"]];
export async function Site({ children, float = true }: { children: React.ReactNode; float?: boolean }) {
  const c = await getContent(), links = NAV.map(([h, t]) => <Link key={h} href={h}>{t}</Link>);
  return <>
    <header className="top on-dark noprint"><Link className="logo" href="/" aria-label="FarmFete home"><Logo /></Link><nav className="wide" aria-label="Main">{links}</nav><Link className="btn light" href="/book">Book</Link>
      <details><summary>Menu</summary><nav aria-label="Main">{links}</nav></details></header>
    <main>{children}</main>
    <footer className="site on-dark noprint"><div><Word height={30} /><p style={{ marginTop: 18 }}>{c.address}</p></div>
      <div><a href={`tel:+91${c.phone}`}>{showPhone(c.phone)}</a>{c.email && <a href={`mailto:${c.email}`}>{c.email}</a>}{c.instagram && <a href={c.instagram}>Instagram</a>}{c.mapsUrl && <a href={c.mapsUrl}>Google Maps</a>}</div>
      <div><Link href="/policies">Booking and cancellation policy</Link><Link href="/policies#privacy">Privacy</Link><Link href="/admin">Owner sign in</Link></div></footer>
    {float && <WaButton href={wa(c.phone, "Hello FarmFete, I’d like to know about a stay.")} />}
  </>;
}
