import { Repeat, ShieldAlert, Star } from "lucide-react";
import { cn } from "@/lib/utils";

/** Repeat-guest badge: shown wherever a guest appears. `stays` = stays already had. */
export function RepeatBadge({ stays, className, short = false }: { stays: number; className?: string; short?: boolean }) {
  if (stays < 1) return null;
  const label = short ? "Repeat" : stays === 1 ? "Returning guest" : `Returning · ${stays} earlier stays`;
  return (
    <span title={`${stays} earlier stay${stays === 1 ? "" : "s"}`} className={cn("inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-900 dark:bg-violet-950 dark:text-violet-200", className)}>
      <Repeat className="size-3" aria-hidden />{label}
    </span>
  );
}

export function VipBadge({ tags }: { tags: string[] }) {
  if (!tags.some((t) => t.toLowerCase() === "vip")) return null;
  return <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200"><Star className="size-3" aria-hidden />VIP</span>;
}

export function BlockedBadge({ blocked, reason }: { blocked: boolean; reason?: string | null }) {
  if (!blocked) return null;
  return <span title={reason ?? undefined} className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-900 dark:bg-red-950 dark:text-red-200"><ShieldAlert className="size-3" aria-hidden />Blacklisted</span>;
}
