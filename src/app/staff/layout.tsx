import type { Metadata } from "next";
import { Suspense } from "react";
import { Leaf } from "lucide-react";
import { currentActor } from "@/lib/access/guard";
import { staffTabsFor } from "@/lib/access/nav";
import { staffWords } from "@/lib/i18n/server";
import { BottomTabs } from "@/components/shell/nav-links";
import { PageSkeleton, TabsSkeleton } from "@/components/shell/fallbacks";
import { RegisterServiceWorker } from "@/components/shell/register-sw";
import { AlertsBell } from "@/components/alerts/bell";
import { LangToggle, OfflineSync, StaffSignOut } from "@/components/staff/offline";

export const metadata: Metadata = {
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "FarmFete", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

// access: shell — every page inside calls guardPage with its tab's permission.
export default function StaffLayout({ children }: LayoutProps<"/staff">) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-[17px]">
      <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur print:hidden">
        <Suspense fallback={null}><Offline /></Suspense>
        <div className="mx-auto flex max-w-md items-center justify-between gap-2 px-3 py-2">
          <span className="flex items-center gap-2 font-semibold text-primary"><Leaf className="size-5" aria-hidden /> FarmFete</span>
          <Suspense fallback={null}><WhoAmI /></Suspense>
        </div>
      </header>
      <main className="mx-auto w-full max-w-md flex-1 px-3 pt-3 pb-24 print:max-w-none print:p-0">
        <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
      </main>
      <div className="print:hidden"><Suspense fallback={<TabsSkeleton />}><Tabs /></Suspense></div>
      <RegisterServiceWorker />
    </div>
  );
}

async function Offline() {
  const { w } = await staffWords();
  return <OfflineSync offlineLabel={w("app.offline")} />;
}

async function WhoAmI() {
  const actor = await currentActor();
  if (actor.kind !== "staff") return null;
  const { lang, w } = await staffWords();
  return (
    <div className="flex items-center gap-1 text-sm">
      <LangToggle lang={lang} label={w("app.language")} />
      <AlertsBell href="/staff/alerts" />
      <span className="max-w-24 truncate text-muted-foreground">{actor.name}</span>
      <StaffSignOut />
    </div>
  );
}

async function Tabs() {
  const actor = await currentActor();
  if (actor.kind !== "staff") return null;
  const { lang } = await staffWords();
  return <BottomTabs items={staffTabsFor(actor)} lang={lang} />;
}
