import { Suspense } from "react";
import Link from "next/link";
import { Leaf } from "lucide-react";
import { currentActor } from "@/lib/access/guard";
import { managerNavFor } from "@/lib/access/nav";
import { SidebarLinks } from "@/components/shell/nav-links";
import { PageSkeleton } from "@/components/shell/fallbacks";
import { SignOutButton } from "@/components/shell/sign-out";
import { AlertsBell } from "@/components/alerts/bell";

// access: shell — every page inside calls guardPage with its own permission.
export default function ManagerLayout({ children }: LayoutProps<"/manager">) {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="flex shrink-0 flex-col bg-sidebar p-4 text-sidebar-foreground md:w-60">
        <div className="mb-4 flex items-center justify-between gap-2 px-3 md:mb-6">
          <p className="flex items-center gap-2 font-semibold text-sidebar-primary"><Leaf className="size-5" aria-hidden /> Bookings office</p>
          <Suspense fallback={null}><AlertsBell href="/manager/alerts" /></Suspense>
        </div>
        <nav aria-label="Back office" className="overflow-x-auto"><Suspense fallback={null}><Nav /></Suspense></nav>
        <div className="mt-4 space-y-1 md:mt-auto">
          <Suspense fallback={null}><Elsewhere /></Suspense>
          <SignOutButton className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground" />
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-6">
        <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
      </main>
    </div>
  );
}

async function Nav() {
  const actor = await currentActor();
  if (actor.kind !== "staff") return null;
  return <SidebarLinks items={managerNavFor(actor)} />;
}

/** The Owner goes back to admin; managers to the phone view they use on the floor. */
async function Elsewhere() {
  const actor = await currentActor();
  if (actor.kind !== "staff") return null;
  const owner = actor.baseRole === "OWNER_ADMIN";
  return (
    <Link href={owner ? "/admin" : "/staff/today"} className="block rounded-md px-3 py-2 text-sm text-sidebar-foreground/80 hover:bg-sidebar-accent">
      {owner ? "Back to admin" : "Phone view (today)"}
    </Link>
  );
}
