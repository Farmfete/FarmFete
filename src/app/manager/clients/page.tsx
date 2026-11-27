import Link from "next/link";
import { Download, Users } from "lucide-react";
import { clientList } from "@/server/crm/clients";
import { formatDate } from "@/lib/format/dates";
import { formatINR } from "@/lib/format/money";
import { formatPhone } from "@/lib/format/phone";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BlockedBadge, RepeatBadge, VipBadge } from "@/components/crm/badges";
import { cn } from "@/lib/utils";

const LISTS = [
  ["guests", "Guests"], ["all", "Everyone"], ["winback", "Win-back"], ["dates", "Birthdays & anniversaries"], ["top", "Top guests"], ["blacklist", "Blacklist"],
] as const;

// access: clientList (crm.read); export is export.manage (Owner), duplicates are Owner-only
export default async function Clients({ searchParams }: PageProps<"/manager/clients">) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" && sp[k] ? (sp[k] as string) : undefined);
  const list = (one("list") ?? "guests") as (typeof LISTS)[number][0];
  const r = await clientList.page({ list, q: one("q"), tag: one("tag"), months: one("months") ? Number(one("months")) : 6, days: one("days") ? Number(one("days")) : 30, page: Number(one("page") ?? 1) });
  const href = (patch: Record<string, string>) => `/manager/clients?${new URLSearchParams({ ...(one("q") ? { q: one("q")! } : {}), list, ...patch })}`;
  return (
    <div className="space-y-4">
      <PageHeader title="Clients" subtitle={`${r.total} ${list === "winback" ? `guests with no stay in ${one("months") ?? 6} months` : list === "dates" ? `dates in the next ${one("days") ?? 30} days` : "clients"}`}>
        <div className="flex gap-2">
          {r.canMerge ? <Link href="/manager/clients/duplicates" className={buttonVariants({ size: "sm", variant: "outline" })}><Users aria-hidden />Duplicates</Link> : null}
          {r.canExport ? <a href="/manager/clients/export" download className={buttonVariants({ size: "sm", variant: "outline" })}><Download aria-hidden />Export CSV</a> : null}
        </div>
      </PageHeader>
      <nav aria-label="Lists" className="flex flex-wrap gap-1">
        {LISTS.map(([v, l]) => (
          <Link key={v} href={href({ list: v })} aria-current={list === v ? "page" : undefined} className={cn("rounded-full border px-3 py-1.5 text-sm", list === v ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>{l}</Link>
        ))}
      </nav>
      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        <input type="hidden" name="list" value={list} />
        <label className="space-y-1"><span className="text-muted-foreground">Search</span><input name="q" defaultValue={one("q")} placeholder="Name, phone, email, company, city" className="block h-9 w-72 rounded-md border bg-transparent px-3" /></label>
        <label className="space-y-1"><span className="text-muted-foreground">Tag</span>
          <select name="tag" defaultValue={one("tag") ?? ""} className="block h-9 rounded-md border bg-transparent px-2"><option value="">Any</option>{["VIP", "corporate", "family", "party"].map((t) => <option key={t} value={t}>{t}</option>)}</select>
        </label>
        {list === "winback" ? <label className="space-y-1"><span className="text-muted-foreground">No stay in (months)</span><input name="months" inputMode="numeric" defaultValue={one("months") ?? "6"} className="block h-9 w-24 rounded-md border bg-transparent px-2" /></label> : null}
        {list === "dates" ? <label className="space-y-1"><span className="text-muted-foreground">Next (days)</span><input name="days" inputMode="numeric" defaultValue={one("days") ?? "30"} className="block h-9 w-24 rounded-md border bg-transparent px-2" /></label> : null}
        <button type="submit" className={buttonVariants({ size: "sm" })}>Show</button>
      </form>
      {r.rows.length === 0 ? <EmptyState>No clients here yet.</EmptyState> : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Client</TableHead><TableHead>Stays</TableHead><TableHead>Last stay</TableHead>
              {r.money ? <TableHead className="text-right">Lifetime</TableHead> : null}{r.money ? <TableHead className="text-right">Average</TableHead> : null}
              <TableHead>{list === "dates" ? "Coming up" : "Usual"}</TableHead><TableHead>Rating</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.rows.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-1.5"><Link href={`/manager/clients/${c.id}`} className="font-medium underline-offset-4 hover:underline">{c.name}</Link><RepeatBadge stays={c.stats.stays > 1 ? c.stats.stays - 1 : 0} short /><VipBadge tags={c.tags} /><BlockedBadge blocked={c.blocked} /></div>
                  <div className="text-xs text-muted-foreground">{c.phone ? formatPhone(c.phone) : "—"}{c.company ? ` · ${c.company}` : ""}{c.city ? ` · ${c.city}` : ""}</div>
                </TableCell>
                <TableCell className="tabular-nums">{c.stats.stays}{c.stats.nights ? <span className="text-xs text-muted-foreground"> · {c.stats.nights} n</span> : null}{c.stats.cancellations ? <span className="text-xs text-destructive"> · {c.stats.cancellations} cancelled</span> : null}</TableCell>
                <TableCell className="whitespace-nowrap">{c.stats.lastStay ? formatDate(c.stats.lastStay) : "—"}{c.stats.nextStay ? <div className="text-xs text-emerald-700">next {formatDate(c.stats.nextStay)}</div> : null}</TableCell>
                {r.money ? <TableCell className="text-right tabular-nums">{c.stats.revenuePaise ? formatINR(c.stats.revenuePaise, { decimals: 0 }) : "—"}</TableCell> : null}
                {r.money ? <TableCell className="text-right tabular-nums">{c.stats.averageSpendPaise ? formatINR(c.stats.averageSpendPaise, { decimals: 0 }) : "—"}</TableCell> : null}
                <TableCell className="text-sm">{list === "dates" && c.upcomingDate ? `${c.upcomingDate.kind === "birthday" ? "🎂 Birthday" : "💍 Anniversary"} ${formatDate(c.upcomingDate.date)}` : [c.stats.preferredUnit, c.stats.usualOccasion].filter(Boolean).join(" · ") || "—"}</TableCell>
                <TableCell className="tabular-nums">{c.stats.averageRating ? `★ ${c.stats.averageRating}` : "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {r.pages > 1 ? (
        <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
          {r.page > 1 ? <Link href={href({ page: String(r.page - 1) })} className="underline">Previous</Link> : null}
          <span className="text-muted-foreground">Page {r.page} of {r.pages}</span>
          {r.page < r.pages ? <Link href={href({ page: String(r.page + 1) })} className="underline">Next</Link> : null}
        </nav>
      ) : null}
    </div>
  );
}
