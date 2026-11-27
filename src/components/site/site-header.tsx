import Link from "next/link";
import { Menu } from "lucide-react";
import { t } from "@/lib/content/labels";
import type { Img } from "@/server/site/content";
import { NAV } from "./links";

/** The official logo when the Owner has uploaded one (the version for dark backgrounds, as the header sits on the hero), else the name. */
export function Logo({ name, logo, className }: { name: string; logo: Img | null; className?: string }) {
  if (!logo) return <span className={`font-display text-2xl leading-none tracking-tight ${className ?? ""}`}>{name}</span>;
  const h = 44;
  const w = logo.width && logo.height ? Math.round((logo.width / logo.height) * h) : 160;
  // eslint-disable-next-line @next/next/no-img-element -- owner-uploaded SVG or PNG, sized by its own ratio
  return <img src={logo.url} alt={name} width={w} height={h} className={`h-11 w-auto ${className ?? ""}`} />;
}

export function SiteHeader({ name, logo, labels }: { name: string; logo: Img | null; labels: Record<string, string> }) {
  return (
    <header className="absolute inset-x-0 top-0 z-30 text-ivory">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-5 py-5 sm:px-8">
        <Link href="/" aria-label={`${name}, home`}><Logo name={name} logo={logo} /></Link>
        <nav aria-label="Main" className="hidden items-center gap-6 text-[15px] lg:flex">
          {NAV.map((n) => <Link key={n.href} href={n.href} className="underline-offset-[6px] decoration-marigold decoration-2 hover:underline">{t(labels, n.key)}</Link>)}
          <Link href="/#nights" className="btn btn-light px-4 py-2">{t(labels, "cta.header")}</Link>
        </nav>
        <details className="group relative lg:hidden">
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-full border border-ivory/40 px-3 py-1.5 text-sm [&::-webkit-details-marker]:hidden">
            <Menu className="size-4" aria-hidden /> {t(labels, "nav.menu")}
          </summary>
          <nav aria-label="Main" className="absolute right-0 mt-2 w-56 rounded-lg bg-ivory p-2 text-ink shadow-xl">
            {NAV.map((n) => <Link key={n.href} href={n.href} className="block rounded px-3 py-2 hover:bg-haze/50">{t(labels, n.key)}</Link>)}
            <Link href="/faqs" className="block rounded px-3 py-2 hover:bg-haze/50">{t(labels, "nav.faqs")}</Link>
          </nav>
        </details>
      </div>
    </header>
  );
}

/** For pages without a full-bleed hero: a green band so the white header text stays readable. */
export function PageHero({ title, intro, children }: { title: string; intro?: string; children?: React.ReactNode }) {
  return (
    <div className="bg-field text-ivory">
      <div className="mx-auto max-w-7xl px-5 pb-14 pt-32 sm:px-8 sm:pb-20 sm:pt-40">
        <h1 className="max-w-3xl text-4xl leading-[1.05] sm:text-6xl">{title}</h1>
        {intro ? <p className="sub measure mt-5 text-lg leading-relaxed text-ivory/85">{intro}</p> : null}
        {children}
      </div>
    </div>
  );
}
