import Link from "next/link";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

export const SOURCE_LABEL: Record<string, string> = { DIRECT: "FarmFete", GOOGLE: "Google", AIRBNB: "Airbnb", BOOKING_COM: "Booking.com", MAKEMYTRIP: "MakeMyTrip", OTHER: "Other" };
export const PUBLISH_LABEL: Record<string, string> = { NOT_ELIGIBLE: "Private", AWAITING_APPROVAL: "Can be shown", PUBLISHED: "On the website", WITHDRAWN: "Taken off", REJECTED: "Not shown" };

export function StarRow({ rating, className }: { rating: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)} aria-label={`${rating} of 5 stars`} role="img">
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} aria-hidden className={cn("size-3.5", n <= rating ? "fill-amber-400 text-amber-500" : "text-muted-foreground/40")} />)}
    </span>
  );
}

/** Low scores read red, high green, the middle neutral. */
export function ScorePill({ rating, low, high }: { rating: number; low: number; high: number }) {
  return (
    <span className={cn("rounded-md px-1.5 py-0.5 text-sm font-semibold tabular-nums", rating <= low ? "bg-red-100 text-red-800" : rating >= high ? "bg-emerald-100 text-emerald-800" : "bg-muted")}>{rating}★</span>
  );
}

const TABS = [["/manager/reviews", "Reviews"], ["/manager/reviews/analytics", "Analytics"], ["/manager/reviews/add", "Add or import"], ["/manager/reviews/settings", "Settings"]] as const;

export function ReviewTabs({ current }: { current: (typeof TABS)[number][0] }) {
  return (
    <nav aria-label="Reviews" className="flex flex-wrap gap-1 border-b">
      {TABS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={current === href ? "page" : undefined} className={cn("-mb-px border-b-2 px-3 py-2 text-sm", current === href ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>{label}</Link>
      ))}
    </nav>
  );
}
