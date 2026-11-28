"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  ["/admin/pricing", "Calendar"],
  ["/admin/pricing/rates", "Rates & rules"],
  ["/admin/pricing/weeks", "Week by week"],
  ["/admin/pricing/seasons", "Seasons & stay rules"],
  ["/admin/pricing/promos", "Promo codes"],
  ["/admin/pricing/quote", "What would a guest pay?"],
] as const;

export function PricingTabs() {
  const path = usePathname();
  return (
    <nav aria-label="Pricing" className="flex flex-wrap gap-1 border-b">
      {TABS.map(([href, label]) => {
        const active = path === href;
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm", active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
