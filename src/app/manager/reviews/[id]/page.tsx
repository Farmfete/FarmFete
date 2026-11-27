import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { reviewDetail } from "@/server/reviews/admin";
import { CATEGORY_LABEL, type Category } from "@/server/reviews/core";
import { formatDate, formatDateTime, localDate } from "@/lib/format/dates";
import { formatPhone } from "@/lib/format/phone";
import { publishAction, resolveReviewAction, reviewNoteAction, reviewReplyAction, reviewTagsAction } from "@/app/actions/reviews";
import { ActionButton, ActionForm, Field, TextArea } from "@/components/forms/form";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PUBLISH_LABEL, SOURCE_LABEL, StarRow } from "@/components/reviews/bits";

// access: reviewDetail (review.read); actions are review.manage, publishing review.publish (Owner)
export default async function ReviewPage({ params }: PageProps<"/manager/reviews/[id]">) {
  const { id } = await params;
  const r = await reviewDetail.page(id);
  const cats = Object.entries((r.categoryRatings ?? {}) as Record<string, number>);
  const own = r.source === "DIRECT";
  return (
    <div className="max-w-4xl space-y-4">
      <p className="text-sm"><Link href="/manager/reviews" className="text-muted-foreground underline">All reviews</Link></p>
      <PageHeader title={`${r.rating}★ from ${r.authorDisplayName ?? "a guest"}`} subtitle={`${SOURCE_LABEL[r.source]} · ${formatDate(localDate(r.reviewedAt))}${r.unit ? ` · ${r.unit.name}` : ""}`} />
      <div className="grid gap-4 md:grid-cols-[1fr_18rem]">
        <div className="space-y-4">
          <Card>
            <CardContent className="space-y-4 pt-6">
              <StarRow rating={r.rating} className="[&_svg]:size-5" />
              {r.body ? <p className="whitespace-pre-line">{r.body}</p> : <p className="italic text-muted-foreground">No comment.</p>}
              {cats.length ? (
                <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
                  {cats.map(([k, v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-muted-foreground">{CATEGORY_LABEL[k as Category] ?? k}</dt><dd className="tabular-nums">{v}★</dd></div>)}
                </dl>
              ) : null}
              {r.nps !== null ? <p className="text-sm">Would recommend: <strong className="tabular-nums">{r.nps}/10</strong> <span className="text-muted-foreground">({r.nps >= 9 ? "promoter" : r.nps >= 7 ? "passive" : "detractor"})</span></p> : null}
              {r.mediaIds.length ? (
                <div className="flex flex-wrap gap-2">
                  {r.mediaIds.map((m) => (
                    // eslint-disable-next-line @next/next/no-img-element -- private, guarded route
                    <a key={m} href={`/manager/reviews/photo/${m}`} target="_blank" rel="noreferrer"><img src={`/manager/reviews/photo/${m}`} alt="Guest photo" className="size-28 rounded-md border object-cover" /></a>
                  ))}
                </div>
              ) : null}
              {r.externalUrl ? <a href={r.externalUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm underline">Open on {SOURCE_LABEL[r.source]} <ExternalLink className="size-3.5" aria-hidden /></a> : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Public reply</CardTitle>
              <CardDescription>{own ? "Shown under the review on the website when it's published." : `Keep a copy of what you posted on ${SOURCE_LABEL[r.source]}; the reply itself goes on that site.`}{r.respondedAt ? ` Last saved ${formatDateTime(r.respondedAt)}.` : ""}</CardDescription>
            </CardHeader>
            <CardContent>
              {r.canManage ? (
                <ActionForm action={reviewReplyAction.bind(null, r.id)} submitLabel="Save reply">
                  <TextArea name="body" label="Reply" defaultValue={r.responseBody ?? ""} maxLength={2000} hint="Leave empty and save to remove the reply." />
                </ActionForm>
              ) : <p className="whitespace-pre-line text-sm">{r.responseBody ?? "No reply yet."}</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Team notes</CardTitle><CardDescription>Only staff see these.</CardDescription></CardHeader>
            <CardContent className="space-y-3">
              {r.canManage ? <ActionForm action={reviewNoteAction.bind(null, r.id)} submitLabel="Add note" resetOnSuccess><TextArea name="body" label="Note" rows={3} /></ActionForm> : null}
              {r.reviewNotes.length ? (
                <ul className="space-y-2">
                  {r.reviewNotes.map((n) => <li key={n.id} className="rounded-md bg-muted/60 p-3 text-sm"><p className="whitespace-pre-line">{n.body}</p><p className="mt-1 text-xs text-muted-foreground">{n.author?.displayName ?? "Staff"} · {formatDateTime(n.createdAt)}</p></li>)}
                </ul>
              ) : <p className="text-sm text-muted-foreground">No notes yet.</p>}
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-base">Linked to</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p>Booking: {r.booking ? <Link className="underline" href={`/manager/bookings/${r.booking.code}`}>{r.booking.code}</Link> : <span className="text-muted-foreground">not linked</span>}{r.booking ? <span className="block text-xs text-muted-foreground">{formatDate(r.booking.checkInDate.toISOString().slice(0, 10))} to {formatDate(r.booking.checkOutDate.toISOString().slice(0, 10))}</span> : null}</p>
              <p>Client: {r.contact ? <Link className="underline" href={`/manager/clients/${r.contact.id}`}>{[r.contact.firstName, r.contact.lastName].filter(Boolean).join(" ")}</Link> : <span className="text-muted-foreground">not linked</span>}{r.contact?.phoneE164 ? <span className="block text-xs text-muted-foreground">{formatPhone(r.contact.phoneE164)}</span> : null}</p>
              <div>Staff on duty:
                {r.reviewStaffs.length ? <ul className="mt-1 space-y-0.5">{r.reviewStaffs.map((s) => <li key={s.membership.id}>{s.membership.displayName} <span className="text-xs text-muted-foreground">({s.reason})</span></li>)}</ul> : <span className="text-muted-foreground"> none recorded</span>}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Website</CardTitle><CardDescription>{PUBLISH_LABEL[r.publishState]}{r.publishedAt ? ` since ${formatDate(localDate(r.publishedAt))}` : ""}</CardDescription></CardHeader>
            <CardContent className="text-sm">
              {!own ? <p className="text-muted-foreground">Reviews from {SOURCE_LABEL[r.source]} stay on that site.</p>
                : !r.publicationConsent ? <p className="text-muted-foreground">The guest didn&apos;t agree to show it publicly.</p>
                : !r.canPublish ? <p className="text-muted-foreground">The Owner decides what&apos;s shown.</p>
                : r.publishState === "PUBLISHED" ? <ActionButton action={publishAction.bind(null, r.id, false)} label="Take off the website" />
                : <ActionButton action={publishAction.bind(null, r.id, true)} label="Show on the website" />}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Issues</CardTitle></CardHeader>
            <CardContent>
              {r.canManage ? (
                <ActionForm action={reviewTagsAction.bind(null, r.id)} submitLabel="Save tags">
                  <div className="flex flex-wrap gap-1.5">
                    {[...new Set([...r.suggestedTags, ...r.issueTags])].map((t) => (
                      <label key={t} className="flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-xs has-checked:border-amber-500 has-checked:bg-amber-100">
                        <input type="checkbox" name="tag" value={t} defaultChecked={r.issueTags.includes(t)} className="sr-only" />{t}
                      </label>
                    ))}
                  </div>
                  <Field name="extra" label="Other (comma-separated)" />
                </ActionForm>
              ) : <p className="text-sm">{r.issueTags.join(", ") || "None"}</p>}
            </CardContent>
          </Card>

          {r.improvementTask || r.state !== "RESOLVED" && r.rating <= 3 ? (
            <Card>
              <CardHeader><CardTitle className="text-base">Follow-up</CardTitle>
                <CardDescription>{r.state === "RESOLVED" ? "Handled." : r.improvementTask ? `Task: ${r.improvementTask.title}${r.improvementTask.dueAt ? `, due ${formatDateTime(r.improvementTask.dueAt)}` : ""}` : "Not handled yet."}</CardDescription>
              </CardHeader>
              {r.canManage && r.state !== "RESOLVED" ? <CardContent><ActionForm action={resolveReviewAction.bind(null, r.id)} submitLabel="Mark handled"><Field name="note" label="What was done" /></ActionForm></CardContent> : null}
            </Card>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
