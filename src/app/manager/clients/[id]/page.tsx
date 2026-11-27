import Link from "next/link";
import { redirect } from "next/navigation";
import { MessageCircle, Phone, RotateCcw } from "lucide-react";
import { clientProfile, TAGS } from "@/server/crm/clients";
import { STAGE_LABEL, SOURCES } from "@/server/crm/queries";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { formatINR } from "@/lib/format/money";
import { formatPhone } from "@/lib/format/phone";
import { clientNoteAction, marketingAction, mergeAction, updateClientAction } from "@/app/actions/crm";
import { ActionButton, ActionForm, Checkbox, Field, TextArea } from "@/components/forms/form";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { BlockedBadge, RepeatBadge, VipBadge } from "@/components/crm/badges";
import { StatusBadge } from "@/components/backoffice/labels";

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-xl font-semibold tabular-nums">{value}</p>
      {sub ? <p className="text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

// access: clientProfile (crm.read; money and ID documents per permission; merge Owner only)
export default async function ClientPage({ params, searchParams }: PageProps<"/manager/clients/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const p = await clientProfile.page(id);
  if ("mergedInto" in p) redirect(`/manager/clients/${p.mergedInto}`);
  const c = p.contact;
  const s = p.stats;
  const otherTags = c.tags.filter((t) => !(TAGS as readonly string[]).includes(t));
  const wa = c.phoneE164 ? `https://wa.me/${c.phoneE164.replace(/\D/g, "")}` : null;
  const stayed = p.bookings.filter((b) => ["CHECKED_OUT", "CLOSED", "CHECKED_IN"].includes(b.status));

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Link href="/manager/clients" className="text-sm underline">All clients</Link>
      {sp.merged ? <p role="status" className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">Profiles merged. Everything from the other profile is now here.</p> : null}
      <PageHeader title={c.name} subtitle={[c.phoneE164 ? formatPhone(c.phoneE164) : null, c.email, c.city, c.companyName].filter(Boolean).join(" · ")}>
        <div className="flex flex-wrap items-center gap-2">
          <RepeatBadge stays={s.stays > 1 ? s.stays - 1 : 0} />
          <VipBadge tags={c.tags} />
          <BlockedBadge blocked={c.isBlocked} reason={c.blockedReason} />
          {c.phoneE164 ? <a href={`tel:${c.phoneE164}`} className={buttonVariants({ size: "sm", variant: "outline" })}><Phone aria-hidden />Call</a> : null}
          {wa ? <a href={wa} target="_blank" rel="noreferrer" className={buttonVariants({ size: "sm", variant: "outline" })}><MessageCircle aria-hidden />WhatsApp</a> : null}
          <Link href={`/manager/bookings/new?phone=${encodeURIComponent(c.phoneE164 ?? "")}&name=${encodeURIComponent(c.name)}`} className={buttonVariants({ size: "sm" })}>New booking</Link>
        </div>
      </PageHeader>
      {c.isBlocked ? <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">Blacklisted: {c.blockedReason}</p> : null}

      <section aria-label="Numbers" className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        <Stat label="Stays" value={s.stays} sub={`${s.nights} nights`} />
        {p.money ? <Stat label="Lifetime revenue" value={s.revenuePaise ? formatINR(s.revenuePaise, { decimals: 0 }) : "—"} sub={s.averageSpendPaise ? `average ${formatINR(s.averageSpendPaise, { decimals: 0 })} a stay` : undefined} /> : null}
        <Stat label="Last stay" value={s.lastStay ? formatDate(s.lastStay) : "—"} sub={s.nextStay ? `next ${formatDate(s.nextStay)}` : undefined} />
        <Stat label="Cancellations" value={s.cancellations} sub="incl. no-shows" />
        {p.money ? <Stat label="Dues" value={s.duesPaise ? formatINR(s.duesPaise, { decimals: 0 }) : "—"} /> : null}
        <Stat label="Usually" value={<span className="text-base">{s.preferredUnit ?? "—"}</span>} sub={s.usualOccasion ?? undefined} />
        <Stat label="Reviews" value={s.averageRating ? `★ ${s.averageRating}` : "—"} sub={s.reviews ? `${s.reviews} review${s.reviews === 1 ? "" : "s"}` : undefined} />
      </section>

      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-base">Stays and bookings</CardTitle><CardDescription>“Rebook” opens a new booking with the same home, party, meal plan and add-ons.</CardDescription></CardHeader>
            <CardContent>
              {p.bookings.length ? (
                <ul className="divide-y text-sm">
                  {p.bookings.map((b) => (
                    <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span><Link href={`/manager/bookings/${b.code}`} className="font-medium underline">{b.code}</Link> · {b.bookingUnits.map((u) => u.unit.name).join(", ")} · {formatDate(b.checkIn)} → {formatDate(b.checkOut)}{b.occasion ? ` · ${b.occasion}` : ""}</span>
                      <span className="flex items-center gap-2">
                        <StatusBadge status={b.status} />
                        {p.money && b.quote ? <span className="tabular-nums text-muted-foreground">{formatINR(b.quote.totalPaise, { decimals: 0 })}</span> : null}
                        {stayed.includes(b) || b.status === "CANCELLED" ? <Link href={`/manager/bookings/new?rebook=${b.code}`} className={buttonVariants({ size: "sm", variant: "outline" })}><RotateCcw aria-hidden />Rebook</Link> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted-foreground">No bookings yet.</p>}
            </CardContent>
          </Card>

          {p.queries.length ? (
            <Card>
              <CardHeader><CardTitle className="text-base">Queries</CardTitle></CardHeader>
              <CardContent>
                <ul className="divide-y text-sm">
                  {p.queries.map((q) => (
                    <li key={q.id} className="flex justify-between gap-2 py-1.5">
                      <Link href={`/manager/queries/${q.id}`} className="underline">{formatDateTime(q.createdAt)} · {SOURCES[q.sourceDetail as keyof typeof SOURCES] ?? "Query"}</Link>
                      <span className="text-muted-foreground">{STAGE_LABEL[q.status]}{q.lostReason ? ` (${q.lostReason})` : ""}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader><CardTitle className="text-base">Profile</CardTitle></CardHeader>
            <CardContent>
              {p.canEdit ? (
                <ActionForm action={updateClientAction.bind(null, c.id)} submitLabel="Save profile" className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field name="firstName" label="First name" defaultValue={c.firstName} required />
                    <Field name="lastName" label="Last name" defaultValue={c.lastName ?? ""} />
                    <Field name="email" label="Email" type="email" defaultValue={c.email ?? ""} />
                    <Field name="city" label="City" defaultValue={c.city ?? ""} />
                    <Field name="companyName" label="Company" defaultValue={c.companyName ?? ""} />
                    <Field name="gstin" label="GSTIN" defaultValue={c.gstin ?? ""} />
                    <Field name="birthday" label="Birthday" type="date" defaultValue={c.birthday ?? ""} />
                    <Field name="anniversary" label="Anniversary" type="date" defaultValue={c.anniversary ?? ""} />
                  </div>
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium">Tags</legend>
                    <div className="flex flex-wrap gap-4">{TAGS.map((t) => <Checkbox key={t} name="tags" value={t} label={t === "blacklist" ? "Blacklist" : t} defaultChecked={c.tags.includes(t)} />)}</div>
                    <Field name="otherTags" label="Other tags (comma-separated)" defaultValue={otherTags.join(", ")} />
                    <Field name="blockedReason" label="Blacklist reason" defaultValue={c.blockedReason ?? ""} hint="Required when Blacklist is ticked. Shown on every booking of this guest." />
                  </fieldset>
                </ActionForm>
              ) : (
                <p className="text-sm">{c.tags.join(", ") || "No tags"}</p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-base">Marketing</CardTitle><CardDescription>Birthday, anniversary and win-back messages. Booking messages are always sent.</CardDescription></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {(["WHATSAPP", "EMAIL"] as const).map((ch) => {
                const state = ch === "WHATSAPP" ? p.marketing.whatsapp : p.marketing.email;
                return (
                  <div key={ch} className="flex items-center justify-between gap-2">
                    <span>{ch === "WHATSAPP" ? "WhatsApp" : "Email"}: <strong>{state === "GRANTED" ? "opted in" : state === "WITHDRAWN" || state === "DENIED" ? "opted out" : "not asked"}</strong></span>
                    {p.canEdit ? <ActionButton action={marketingAction.bind(null, c.id, ch, state !== "GRANTED")} label={state === "GRANTED" ? "Opt out" : "Opt in"} /> : null}
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Notes</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {p.notes.map((n) => (
                <div key={n.id} className={n.isPinned ? "rounded-md border border-primary/40 bg-primary/5 p-2 text-sm" : "rounded-md border p-2 text-sm"}>
                  <p className="whitespace-pre-line">{n.body}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{n.author?.displayName ?? "staff"} · {formatDateTime(n.createdAt)}</p>
                </div>
              ))}
              {p.canEdit ? (
                <ActionForm action={clientNoteAction.bind(null, c.id)} submitLabel="Add note" resetOnSuccess>
                  <TextArea name="body" label="Note" rows={3} required />
                  <Checkbox name="pinned" label="Pin" />
                </ActionForm>
              ) : null}
            </CardContent>
          </Card>

          {p.idDocuments ? (
            <Card>
              <CardHeader><CardTitle className="text-base">ID documents</CardTitle><CardDescription>Kept privately; deleted automatically after the retention period.</CardDescription></CardHeader>
              <CardContent>
                {p.idDocuments.length ? (
                  <ul className="space-y-1 text-sm">{p.idDocuments.map((d) => <li key={d.id}>{d.bookingGuest.fullName} · {d.idType.replace(/_/g, " ").toLowerCase()}{d.idLast4 ? ` ··${d.idLast4}` : ""} · {d.bookingGuest.booking.code} · deleted {formatDate(d.deleteDueAt.toISOString().slice(0, 10))}</li>)}</ul>
                ) : <p className="text-sm text-muted-foreground">None on file.</p>}
              </CardContent>
            </Card>
          ) : null}

          {p.reviews.length ? (
            <Card>
              <CardHeader><CardTitle className="text-base">Reviews</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">{p.reviews.map((r) => <p key={r.id}>★ {r.rating} · {formatDate(r.createdAt.toISOString().slice(0, 10))}{r.body ? <span className="block text-muted-foreground">{r.body.slice(0, 200)}</span> : null}</p>)}</CardContent>
            </Card>
          ) : null}

          {p.canMerge && p.duplicates.length ? (
            <Card>
              <CardHeader><CardTitle className="text-base">Possible duplicates</CardTitle><CardDescription>Merging moves everything into this profile. It can&apos;t be undone and is logged.</CardDescription></CardHeader>
              <CardContent className="space-y-2 text-sm">
                {p.duplicates.map((d) => (
                  <div key={d.id} className="space-y-1 rounded-md border p-2">
                    <Link href={`/manager/clients/${d.id}`} className="font-medium underline">{d.name}</Link>
                    <p className="text-xs text-muted-foreground">{[d.phone ? formatPhone(d.phone) : null, d.email, d.city].filter(Boolean).join(" · ")} — {d.why.join(", ")}</p>
                    <ActionButton action={mergeAction.bind(null, c.id, d.id)} label="Merge into this profile" confirm={`Merge ${d.name} into ${c.name}? This can't be undone.`} danger />
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
