import Link from "next/link";
import { MessageCircle, Phone } from "lucide-react";
import { queryAvailability, queryDetail, STAGE_LABEL, SOURCES, QUERY_TYPES } from "@/server/crm/queries";
import { pricingSetup } from "@/server/pricing/admin";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { formatINR, paiseToRupeeString } from "@/lib/format/money";
import { formatPhone } from "@/lib/format/phone";
import { followUpAction, logContactAction, moveQueryAction, sendQuoteAction, updateQueryAction } from "@/app/actions/crm";
import { ActionButton, ActionForm, Checkbox, Field, Select, TextArea } from "@/components/forms/form";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { RepeatBadge } from "@/components/crm/badges";
import { StatusBadge } from "@/components/backoffice/labels";
import { cn } from "@/lib/utils";

/** Minutes since a moment (read once per request, outside the component body). */
function waitingFor(since: Date) {
  return Math.round((new Date().getTime() - since.getTime()) / 60_000);
}
const ago = (min: number) => (min < 60 ? `${min} min` : min < 2880 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} days`);

// access: queryDetail (crm.read); availability needs inventory.read; quoting is crm.manage + booking.manage (guarded ops)
export default async function QueryPage({ params, searchParams }: PageProps<"/manager/queries/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const q = await queryDetail.page(id);
  const s = (k: string) => (typeof sp[k] === "string" && sp[k] ? (sp[k] as string) : undefined);
  const want = s("ci") && s("co") ? { checkIn: s("ci")!, checkOut: s("co")!, adults: Number(s("a") ?? q.adults ?? 2), children: Number(s("c") ?? q.childAges.length) } : undefined;
  const canCheck = !!(want ?? (q.checkIn && q.checkOut));
  const av = canCheck && q.canQuote ? await queryAvailability.page(id, want).catch((e: Error) => ({ error: e.message })) : null;
  const mealPlans = q.canQuote ? (await pricingSetup.page()).mealPlans : [];
  const open = q.stage !== "WON" && q.stage !== "LOST";
  const responded = q.firstResponseAt ? Math.round((q.firstResponseAt.getTime() - q.createdAt.getTime()) / 60_000) : null;
  const wa = q.phoneE164 ? `https://wa.me/${q.phoneE164.replace(/\D/g, "")}?text=${encodeURIComponent(`Hi ${q.name.split(" ")[0]}, this is FarmFete about your enquiry.`)}` : null;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Link href="/manager/queries" className="text-sm underline">All queries</Link>
      <PageHeader title={q.name} subtitle={`${SOURCES[q.sourceDetail as keyof typeof SOURCES] ?? q.channel.toLowerCase()} · ${formatDateTime(q.createdAt)} · ${STAGE_LABEL[q.status]}`}>
        <div className="flex flex-wrap items-center gap-2">
          <RepeatBadge stays={q.stays} />
          {q.phoneE164 ? <a href={`tel:${q.phoneE164}`} className={buttonVariants({ size: "sm", variant: "outline" })}><Phone aria-hidden />{formatPhone(q.phoneE164)}</a> : null}
          {wa ? <a href={wa} target="_blank" rel="noreferrer" className={buttonVariants({ size: "sm", variant: "outline" })}><MessageCircle aria-hidden />WhatsApp</a> : null}
          {q.contactId ? <Link href={`/manager/clients/${q.contactId}`} className={buttonVariants({ size: "sm", variant: "ghost" })}>Client profile</Link> : null}
        </div>
      </PageHeader>
      <p className="text-sm text-muted-foreground">
        First response: {responded !== null ? <strong className="text-foreground">{ago(responded)}</strong> : <strong className="text-destructive">waiting {ago(waitingFor(q.createdAt))}</strong>}
        {q.lostReason ? ` · Lost: ${q.lostReason}` : ""}
      </p>

      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-base">Check availability and quote</CardTitle><CardDescription>Prices from the pricing engine, including any repeat-guest discount for this phone number.</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              <form method="get" className="grid items-end gap-2 sm:grid-cols-5">
                <label className="space-y-1 text-sm"><span className="text-muted-foreground">Check-in</span><input type="date" name="ci" defaultValue={want?.checkIn ?? q.checkIn ?? ""} required className="block h-9 w-full rounded-md border bg-transparent px-2" /></label>
                <label className="space-y-1 text-sm"><span className="text-muted-foreground">Check-out</span><input type="date" name="co" defaultValue={want?.checkOut ?? q.checkOut ?? ""} required className="block h-9 w-full rounded-md border bg-transparent px-2" /></label>
                <label className="space-y-1 text-sm"><span className="text-muted-foreground">Adults</span><input name="a" inputMode="numeric" defaultValue={String(want?.adults ?? q.adults ?? 2)} className="block h-9 w-full rounded-md border bg-transparent px-2" /></label>
                <label className="space-y-1 text-sm"><span className="text-muted-foreground">Children</span><input name="c" inputMode="numeric" defaultValue={String(want?.children ?? q.childAges.length)} className="block h-9 w-full rounded-md border bg-transparent px-2" /></label>
                <button type="submit" className={buttonVariants({ size: "sm" })}>Check</button>
              </form>
              {av && "error" in av ? <p className="text-sm text-destructive">{av.error}</p> : null}
              {av && !("error" in av) ? (
                <ul className="space-y-2">
                  {av.homes.map((h) => (
                    <li key={h.unitId} className={cn("rounded-lg border p-3", !h.available && "opacity-60")}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{h.name} <span className="text-sm font-normal text-muted-foreground">up to {h.maxOccupancy}</span></span>
                        {h.available ? (
                          h.price && h.price.totalPaise ? <span className="font-semibold tabular-nums">{formatINR(h.price.totalPaise, { decimals: 0 })} <span className="text-xs font-normal text-muted-foreground">{av.nights} nights, incl. GST</span></span> : <span className="text-sm text-muted-foreground">{h.price?.note}</span>
                        ) : <span className="text-sm text-destructive">Taken ({h.conflicts.join(", ")})</span>}
                      </div>
                      {h.price?.repeat ? <p className="text-xs text-violet-700 dark:text-violet-300">{h.price.repeat}</p> : null}
                      {h.price?.note && h.price.totalPaise ? <p className="text-xs text-amber-700">{h.price.note}</p> : null}
                      {h.available && h.price?.totalPaise && open ? (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-sm font-medium underline">Send a quote for {h.name}</summary>
                          <ActionForm action={sendQuoteAction.bind(null, q.id, h.unitId)} submitLabel="Send quote" pendingLabel="Sending…" className="mt-3 space-y-3">
                            <input type="hidden" name="checkIn" value={av.checkIn} /><input type="hidden" name="checkOut" value={av.checkOut} />
                            <input type="hidden" name="adults" value={av.adults} /><input type="hidden" name="children" value={av.children} />
                            <div className="grid gap-3 sm:grid-cols-3">
                              <Select name="mealPlan" label="Meal plan" options={[{ value: "", label: "Default" }, ...mealPlans.map((m) => ({ value: m.code, label: m.name }))]} />
                              <Field name="discount" label="Discount (₹)" inputMode="decimal" />
                              <Field name="discountReason" label="Reason for discount" />
                            </div>
                            <Checkbox name="hold" label="Hold the dates (24 h) and include a pay-now link" defaultChecked hint="Paying confirms the booking and converts this query. Without it, the guest gets the price only." />
                            <div className="grid gap-3 sm:grid-cols-3">
                              <Select name="plan" label="Pay-now amount" options={[{ value: "ADVANCE", label: "Advance" }, { value: "FULL", label: "Full amount" }]} />
                              <Field name="email" label="Email (for the quote)" type="email" defaultValue={q.email ?? ""} />
                              <Select name="validDays" label="Price valid for" options={[{ value: "3", label: "3 days" }, { value: "1", label: "1 day" }, { value: "7", label: "7 days" }]} />
                            </div>
                            <fieldset className="flex flex-wrap gap-4 text-sm"><legend className="mb-1 text-sm font-medium">Send by</legend>
                              <Checkbox name="channels" value="WHATSAPP" label="WhatsApp" defaultChecked={!!q.phoneE164} />
                              <Checkbox name="channels" value="EMAIL" label="Email" defaultChecked={!!q.email} />
                            </fieldset>
                          </ActionForm>
                        </details>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : !canCheck ? <p className="text-sm text-muted-foreground">Pick dates to see what&apos;s free{q.flexibleDates ? " (the guest is flexible)" : ""}.</p> : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Quotes sent</CardTitle></CardHeader>
            <CardContent>
              {q.quotes.length ? (
                <ul className="divide-y text-sm">
                  {q.quotes.map((x) => (
                    <li key={x.id} className="flex flex-wrap justify-between gap-2 py-2">
                      <span>{x.unit} · {x.checkIn ? `${formatDate(x.checkIn)} → ${formatDate(x.checkOut!)}` : ""} · {x.adults} adults{x.childAges.length ? `, ${x.childAges.length} children` : ""}</span>
                      <span className="tabular-nums">{formatINR(x.totalPaise, { decimals: 0 })} · {x.accepted ? "held as a booking" : x.status.toLowerCase()} · until {formatDateTime(x.validUntil)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted-foreground">None yet.</p>}
              {q.bookings.length ? (
                <div className="mt-3 space-y-1 text-sm">
                  {q.bookings.map((b) => <p key={b.id}><Link href={`/manager/bookings/${b.code}`} className="font-medium underline">{b.code}</Link> <StatusBadge status={b.status} /> {formatDate(b.checkIn!)} → {formatDate(b.checkOut!)}{b.holdExpiresAt ? ` · held until ${formatDateTime(b.holdExpiresAt)}` : ""}</p>)}
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader>
            <CardContent>
              <ActionForm action={updateQueryAction.bind(null, q.id)} submitLabel="Save details" className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field name="name" label="Name" defaultValue={q.name} />
                  <Field name="email" label="Email" type="email" defaultValue={q.email ?? ""} />
                  <Select name="queryType" label="Type" defaultValue={q.queryType ?? "STAY"} options={Object.entries(QUERY_TYPES).map(([value, label]) => ({ value, label }))} />
                  <Field name="checkIn" label="Check-in" type="date" defaultValue={q.checkIn ?? ""} />
                  <Field name="checkOut" label="Check-out" type="date" defaultValue={q.checkOut ?? ""} />
                  <div className="pt-7"><Checkbox name="flexible" label="Flexible dates" defaultChecked={q.flexibleDates} /></div>
                  <Field name="adults" label="Adults" inputMode="numeric" defaultValue={q.adults ? String(q.adults) : ""} />
                  <Field name="children" label="Children" inputMode="numeric" defaultValue={String(q.childAges.length)} />
                  <Field name="budget" label="Budget (₹)" inputMode="decimal" defaultValue={q.budgetPaise ? paiseToRupeeString(q.budgetPaise) : ""} />
                  <Field name="occasion" label="Occasion" defaultValue={q.occasion ?? q.eventType ?? ""} />
                  <Select name="assignee" label="Assigned to" defaultValue={q.assignee?.id ?? ""} options={[{ value: "", label: "Nobody" }, ...q.staff.map((m) => ({ value: m.id, label: m.displayName }))]} />
                </div>
                <TextArea name="notes" label="Notes" defaultValue={q.message ?? ""} rows={4} />
              </ActionForm>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Contact log</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <ActionForm action={logContactAction.bind(null, q.id)} submitLabel="Log it" resetOnSuccess className="grid items-end gap-2 sm:grid-cols-[10rem_1fr_auto] [&>div:last-child]:pb-0.5">
                <Select name="how" label="How" options={[{ value: "call", label: "Called" }, { value: "whatsapp", label: "WhatsApp" }, { value: "email", label: "Email" }]} />
                <Field name="note" label="What was said" />
              </ActionForm>
              {q.messages.length ? (
                <ul className="divide-y text-sm">{q.messages.map((m) => <li key={m.id} className="py-1.5"><span className="text-muted-foreground">{formatDateTime(m.createdAt)} · </span>{m.body}</li>)}</ul>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          {open ? (
            <Card>
              <CardHeader><CardTitle className="text-base">Stage</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {(["CONTACTED", "QUOTED", "AWAITING_DECISION"] as const).map((st) => (
                    <ActionButton key={st} action={moveQueryAction.bind(null, q.id, st)} label={STAGE_LABEL[st]} />
                  ))}
                </div>
                <Link href={`/manager/bookings/new?enquiry=${q.id}`} className={buttonVariants({ className: "w-full" })}>Convert to booking</Link>
                <details id="lost" className="rounded-md border p-3" open={sp.lost !== undefined}>
                  <summary className="cursor-pointer text-sm font-medium">Mark as lost</summary>
                  <ActionForm action={moveQueryAction.bind(null, q.id, "LOST")} submitLabel="Mark lost" danger className="mt-2">
                    <Select name="lostReason" label="Why" options={[{ value: "", label: "Choose…" }, ...["Price too high", "Dates not available", "Booked elsewhere", "No response", "Plans cancelled", "Not a fit (group size / type)"].map((v) => ({ value: v, label: v }))]} />
                  </ActionForm>
                </details>
              </CardContent>
            </Card>
          ) : null}

          {open ? (
            <Card>
              <CardHeader><CardTitle className="text-base">Follow up</CardTitle><CardDescription>{q.nextFollowUpAt ? `Next: ${formatDateTime(q.nextFollowUpAt)}` : "No reminder set."}</CardDescription></CardHeader>
              <CardContent>
                <ActionForm action={followUpAction.bind(null, q.id)} submitLabel="Set reminder" className="space-y-3">
                  <div className="flex flex-wrap gap-1 text-sm">
                    {[["1h", "In 1 hour"], ["3h", "In 3 hours"], ["tomorrow", "Tomorrow 10 am"], ["3d", "In 3 days"], ["clear", "Clear"]].map(([v, l], i) => (
                      <label key={v} className="cursor-pointer rounded-full border px-3 py-1.5 has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground">
                        <input type="radio" name="when" value={v} defaultChecked={i === 2} className="sr-only" />{l}
                      </label>
                    ))}
                  </div>
                  <Field name="note" label="Note" placeholder="Optional" />
                </ActionForm>
              </CardContent>
            </Card>
          ) : null}

          {q.tasks.length ? (
            <Card>
              <CardHeader><CardTitle className="text-base">Follow-up tasks</CardTitle></CardHeader>
              <CardContent><ul className="space-y-1 text-sm">{q.tasks.map((t) => <li key={t.id} className={t.state === "CANCELLED" ? "text-muted-foreground line-through" : undefined}>{t.title} · {formatDateTime(t.dueAt)}</li>)}</ul></CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader><CardTitle className="text-base">Where they came from</CardTitle></CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p>{SOURCES[q.sourceDetail as keyof typeof SOURCES] ?? q.channel.toLowerCase()}{q.productInterest ? ` · ${q.productInterest}` : ""}</p>
              {(() => {
                const u = (q.utm ?? {}) as { firstTouch?: Record<string, string> | null; lastTouch?: Record<string, string> | null; page?: string | null };
                const t = u.lastTouch ?? u.firstTouch;
                return t ? <p className="text-muted-foreground">{[t.utm_source, t.utm_medium, t.utm_campaign].filter(Boolean).join(" / ") || t.referrer || "direct"}{t.landing ? ` · landed on ${t.landing}` : ""}</p> : <p className="text-muted-foreground">No campaign recorded</p>;
              })()}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
