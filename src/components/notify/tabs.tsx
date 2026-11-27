import Link from "next/link";
import { cn } from "@/lib/utils";

const TABS = [["/admin/notifications", "Templates"], ["/admin/notifications/log", "Send log"], ["/admin/notifications/settings", "Settings"]] as const;

export function NotifyTabs({ current }: { current: (typeof TABS)[number][0] }) {
  return (
    <nav aria-label="Messages" className="mb-6 flex gap-1 border-b">
      {TABS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={current === href ? "page" : undefined} className={cn("-mb-px border-b-2 px-3 py-2 text-sm", current === href ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>{label}</Link>
      ))}
    </nav>
  );
}
