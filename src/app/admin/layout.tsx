import { Suspense } from "react";
import { Leaf } from "lucide-react";
import { currentActor } from "@/lib/access/guard";
import { adminNavFor } from "@/lib/access/nav";
import { SidebarLinks } from "@/components/shell/nav-links";
import { PageSkeleton } from "@/components/shell/fallbacks";
import { SignOutButton } from "@/components/shell/sign-out";

// access: shell — every page inside calls guardPage with its own permission.
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-60 shrink-0 flex-col bg-sidebar p-4 text-sidebar-foreground md:flex">
        <p className="mb-6 flex items-center gap-2 px-3 font-semibold text-sidebar-primary"><Leaf className="size-5" aria-hidden /> FarmFete admin</p>
        <Suspense fallback={null}><AdminNav /></Suspense>
        <div className="mt-auto"><SignOutButton className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground" /></div>
      </aside>
      <main className="flex-1 overflow-x-auto p-6">
        <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
      </main>
    </div>
  );
}

async function AdminNav() {
  const actor = await currentActor();
  if (actor.kind !== "staff") return null;
  return <SidebarLinks items={adminNavFor(actor)} />;
}
