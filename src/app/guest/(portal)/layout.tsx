import { Suspense } from "react";
import Link from "next/link";
import { Leaf } from "lucide-react";
import { PageSkeleton } from "@/components/shell/fallbacks";
import { SignOutButton } from "@/components/shell/sign-out";
import { Analytics } from "@/components/site/analytics";
import { siteData } from "@/server/site/content";

// access: shell — pages inside call guardPage({ audience: ["guest"] }). siteData() is public content (anonymous role).
export default async function GuestLayout({ children }: LayoutProps<"/guest">) {
  const { settings } = await siteData();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <Link href="/guest" className="flex items-center gap-2 font-semibold text-primary">
            <Leaf className="size-5" aria-hidden /> My FarmFete
          </Link>
          <div className="flex items-center gap-3 text-sm"><Link href="/guest/privacy" className="text-muted-foreground hover:underline">Your data</Link><SignOutButton /></div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-6">
        <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
      </main>
      <Analytics ga4={settings.ga4} pixel={settings.pixel} />
    </div>
  );
}
