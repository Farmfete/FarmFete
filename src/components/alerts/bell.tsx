import Link from "next/link";
import { Bell } from "lucide-react";
import { myAlertCount } from "@/server/notify/staff-alerts";

/** Header bell: open alerts (to acknowledge or read). */
export async function AlertsBell({ href }: { href: string }) {
  const n = await myAlertCount.page();
  return (
    <Link href={href} aria-label={n ? `${n} alert${n === 1 ? "" : "s"} to read` : "Alerts"} className="relative grid size-9 place-items-center rounded-md hover:bg-muted">
      <Bell className="size-5" aria-hidden />
      {n ? <span className="absolute -top-0.5 -right-0.5 grid min-w-5 place-items-center rounded-full bg-destructive px-1 text-xs font-semibold text-white">{n > 99 ? "99+" : n}</span> : null}
    </Link>
  );
}
