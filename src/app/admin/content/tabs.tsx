"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  ["/admin/content", "Overview"],
  ["/admin/content/theme", "Theme"],
  ["/admin/content/brand", "Logo & cover"],
  ["/admin/content/labels", "Buttons & menu"],
  ["/admin/content/sections", "Page sections"],
  ["/admin/content/gallery", "Photos"],
  ["/admin/content/items/HIGHLIGHT", "Highlights"],
  ["/admin/content/items/EXPERIENCE", "Experiences"],
  ["/admin/content/items/EVENT_TYPE", "Events"],
  ["/admin/content/items/INSTAGRAM", "Instagram"],
  ["/admin/content/faqs", "FAQs"],
  ["/admin/content/settings", "Settings"],
] as const;

export function ContentTabs() {
  const path = usePathname();
  return (
    <nav aria-label="Website content" className="flex flex-wrap gap-1 border-b">
      {TABS.map(([href, label]) => {
        const active = href === "/admin/content" ? path === href || path.startsWith("/admin/content/pages") : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm", active ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
