import Link from "next/link";
import { currentActor } from "@/lib/access/guard";
import type { Permission } from "@/lib/access/catalogue";
import { cn } from "@/lib/utils";

const TABS: [string, string, Permission][] = [
  ["/manager/accounts", "Balances", "books.statements"],
  ["/manager/accounts/statement", "Statements", "books.statements"],
  ["/manager/accounts/expenses", "Expenses", "expense.read"],
  ["/manager/accounts/cash", "Cash closing", "books.statements"],
  ["/manager/accounts/transfers", "Transfers", "books.manage"],
  ["/manager/accounts/reconcile", "Bank & Razorpay", "books.manage"],
  ["/manager/accounts/reports", "Reports", "books.read"],
  ["/manager/accounts/chart", "Chart of accounts", "books.read"],
];

/** The Accounts section's tabs, showing only what this person can open. */
export async function AccountsTabs({ current }: { current: string }) {
  const actor = await currentActor();
  const has = (p: Permission) => actor.kind === "staff" && (actor.permissions.has(p) || (p === "books.statements" && actor.permissions.has("books.read")));
  return (
    <nav aria-label="Accounts" className="flex flex-wrap gap-1 border-b">
      {TABS.filter(([, , p]) => has(p)).map(([href, label]) => (
        <Link key={href} href={href} aria-current={current === href ? "page" : undefined} className={cn("-mb-px border-b-2 px-3 py-2 text-sm", current === href ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>{label}</Link>
      ))}
    </nav>
  );
}

export function Money({ paise, className }: { paise: number | null | undefined; className?: string }) {
  if (paise === null || paise === undefined) return <span className={cn("text-muted-foreground", className)}>—</span>;
  const s = (Math.abs(paise) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return <span className={cn("tabular-nums", paise < 0 && "text-red-700", className)}>{paise < 0 ? "−" : ""}₹{s}</span>;
}
