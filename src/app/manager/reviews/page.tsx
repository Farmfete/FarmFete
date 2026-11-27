import Link from "next/link";
import { Camera, MessageSquareReply, StickyNote } from "lucide-react";
import { reviewList, SOURCES } from "@/server/reviews/admin";
import { formatDate, localDate } from "@/lib/format/dates";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { buttonVariants } from "@/components/ui/button";
import { PUBLISH_LABEL, ReviewTabs, ScorePill, SOURCE_LABEL } from "@/components/reviews/bits";

const STATUS = [["", "Any"], ["unreplied", "Not replied"], ["open_issue", "Low score, open"], ["awaiting_publish", "Can be shown"], ["published", "On the website"]] as const;

// access: reviewList (review.read)
export default async function Reviews({ searchParams }: PageProps<"/manager/reviews">) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" && sp[k] ? (sp[k] as string) : undefined);
  const filter = { source: one("source"), score: one("score"), unitId: one("unit"), month: one("month"), tag: one("tag"), status: one("status"), q: one("q") };
  const r = await reviewList.page({ ...(filter as object), page: Number(one("page") ?? 1) });
  const href = (patch: Record<string, string>) => `/manager/reviews?${new URLSearchParams({ ...Object.fromEntries(Object.entries({ ...filter, unit: filter.unitId, unitId: undefined }).filter(([, v]) => v)) as Record<string, string>, ...patch })}`;
  const sel = "block h-9 rounded-md border bg-transparent px-2";
  return (
    <div className="space-y-4">
      <PageHeader title="Reviews" subtitle={`${r.total} review${r.total === 1 ? "" : "s"}`} />
      <ReviewTabs current="/manager/reviews" />
      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        <label className="space-y-1"><span className="text-muted-foreground">Source</span>
          <select name="source" defaultValue={filter.source ?? ""} className={sel}><option value="">All</option>{Object.entries(SOURCES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="space-y-1"><span className="text-muted-foreground">Score</span>
          <select name="score" defaultValue={filter.score ?? ""} className={sel}><option value="">Any</option><option value="low">{r.low}★ and below</option><option value="high">{r.high}★ and above</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}★</option>)}</select></label>
        <label className="space-y-1"><span className="text-muted-foreground">Home</span>
          <select name="unit" defaultValue={filter.unitId ?? ""} className={sel}><option value="">All</option>{r.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <label className="space-y-1"><span className="text-muted-foreground">Month</span><input type="month" name="month" defaultValue={filter.month} className={sel} /></label>
        <label className="space-y-1"><span className="text-muted-foreground">Issue</span>
          <select name="tag" defaultValue={filter.tag ?? ""} className={sel}><option value="">Any</option>{r.tags.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
        <label className="space-y-1"><span className="text-muted-foreground">Status</span>
          <select name="status" defaultValue={filter.status ?? ""} className={sel}>{STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="space-y-1"><span className="text-muted-foreground">Words</span><input name="q" defaultValue={filter.q} placeholder="Text or name" className={`${sel} w-40 px-3`} /></label>
        <button type="submit" className={buttonVariants({ size: "sm" })}>Show</button>
        {Object.values(filter).some(Boolean) ? <Link href="/manager/reviews" className="self-center text-muted-foreground underline">Clear</Link> : null}
      </form>
      {r.rows.length === 0 ? <EmptyState>No reviews match. Guests get the review link the day after check-out; Google, Airbnb and Booking.com reviews can be added or imported.</EmptyState> : (
        <ul className="divide-y rounded-lg border">
          {r.rows.map((x) => (
            <li key={x.id}>
              <Link href={`/manager/reviews/${x.id}`} className="block space-y-1.5 p-4 hover:bg-muted/50">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <ScorePill rating={x.rating} low={r.low} high={r.high} />
                  <span className="font-medium">{x.authorDisplayName ?? "Guest"}</span>
                  <span className="text-sm text-muted-foreground">{SOURCE_LABEL[x.source]} · {formatDate(localDate(x.reviewedAt))}{x.unit ? ` · ${x.unit.name}` : ""}{x.booking ? ` · ${x.booking.code}` : ""}</span>
                  {x.nps !== null ? <span className="text-xs text-muted-foreground">NPS {x.nps}</span> : null}
                  <span className="ml-auto text-xs text-muted-foreground">{PUBLISH_LABEL[x.publishState]}</span>
                </div>
                {x.body ? <p className="line-clamp-2 text-sm">{x.body}</p> : <p className="text-sm italic text-muted-foreground">No comment</p>}
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {x.issueTags.map((t) => <span key={t} className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">{t}</span>)}
                  {x.respondedAt ? <span className="inline-flex items-center gap-1"><MessageSquareReply className="size-3.5" aria-hidden />replied</span> : null}
                  {x._count.reviewNotes ? <span className="inline-flex items-center gap-1"><StickyNote className="size-3.5" aria-hidden />{x._count.reviewNotes}</span> : null}
                  {x.mediaIds.length ? <span className="inline-flex items-center gap-1"><Camera className="size-3.5" aria-hidden />{x.mediaIds.length}</span> : null}
                  {x.rating <= r.low && x.state !== "RESOLVED" && x.source === "DIRECT" ? <span className="font-medium text-red-700">needs follow-up</span> : null}
                  {x.reviewStaffs.length ? <span>on duty: {x.reviewStaffs.map((s) => s.membership.displayName).join(", ")}</span> : null}
                </div>
              </Link>
            </li>
          ))}
        </ul>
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
