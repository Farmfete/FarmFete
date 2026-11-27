import { WhatsAppTracker } from "@/components/site/whatsapp-tracker";
import { VisitTracker } from "@/components/site/visit-tracker";
import { siteData } from "@/server/site/content";
import type { Metadata } from "next";
import { fontVariables } from "@/components/site/fonts";
import { themeVars } from "@/lib/content/theme";
import { SiteHeader } from "@/components/site/site-header";
import { SiteFooter } from "@/components/site/site-footer";
import { Floating } from "@/components/site/floating";
import { Analytics } from "@/components/site/analytics";
import { ExitOffer } from "@/components/site/exit-offer";

// The symbol (square logo) is the favicon and phone icon once uploaded.
export async function generateMetadata(): Promise<Metadata> {
  const { settings } = await siteData();
  return settings.symbol ? { icons: { icon: settings.symbol.url, apple: settings.symbol.url } } : {};
}

// access: public-anon — site chrome; all data comes from siteData() (anonymous role, published only).
export default async function PublicLayout({ children }: LayoutProps<"/">) {
  const data = await siteData();
  return (
    <div className={`site ${fontVariables} flex min-h-screen flex-col`} style={themeVars(data.theme) as React.CSSProperties}>
      <a href="#main" className="sr-only z-50 rounded bg-marigold px-4 py-2 text-ink focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <SiteHeader name={data.property.name} logo={data.settings.logoDark ?? data.settings.logo} labels={data.labels} />
      <main id="main" className="flex-1">{children}</main>
      <SiteFooter data={data} />
      <div className="h-[4.5rem] lg:hidden" aria-hidden />
      <Floating whatsapp={data.settings.whatsappE164} message={data.settings.whatsappMessage} />
      <WhatsAppTracker />
      <VisitTracker />
      <Analytics ga4={data.settings.ga4} pixel={data.settings.pixel} />
      <ExitOffer offer={data.settings.exitOffer} />
    </div>
  );
}
