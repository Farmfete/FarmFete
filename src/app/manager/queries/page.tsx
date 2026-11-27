import Link from "next/link";
import { AlarmClock, Clock, Kanban, List } from "lucide-react";
import { queryBoard, dueToday, STAGES, STAGE_LABEL, SOURCES, QUERY_TYPES } from "@/server/crm/queries";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { formatINR } from "@/lib/format/money";
import { formatPhone } from "@/lib/format/phone";
import { moveCardAction, quickAddAction } from "@/app/actions/crm";
import { ActionForm, Checkbox, Field, Select, TextArea } from "@/components/forms/form";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { RepeatBadge } from "@/components/crm/badges";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

type Row = Awaited<ReturnType<typeof queryBoard.page>>["rows"][number];
const CHANNELS = [["PHONE", "Call"], ["WHATSAPP", "WhatsApp"], ["INSTAGRAM", "Instagram DM"], ["EMAIL", "Email"], ["WALK_IN", "Walk-in"], ["REFERRAL", "Referral"]] as const;
const STAGE_TONE: Record<string, string> = { NEW: "border-t-sky-500", CONTACTED: "border-t-indigo-500", QUOTED: "border-t-amber-500", AWAITING_DECISION: "border-t-orange-500", WON: "border-t-emerald-600", LOST: "border-t-zinc-400" };

function ago(min: number) {
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h`;
  return `${Math.round(min / 1440)} d`;
}
function when(r: Row) {
  if (r.checkIn && r.checkOut) return `${formatDate(r.checkIn)} → ${formatDate(r.checkOut)}${r.flexibleDates ? " (flexible)" : ""}`;
  return r.flexibleDates ? "Flexible dates" : "No dates yet";
}
function party(r: Row) {
  return [r.adults ? `${r.adults} adults` : null, r.childAges.length ? `${r.childAges.length} children` : null].filter(Boolean).join(", ") || "Guests not known";
}

function Card({ r }: { r: Row }) {
  return (
    <li className={cn("space-y-1.5 rounded-lg border bg-card p-3 text-sm shadow-xs", r.overdue && "ring-2 ring-destructive/60")}>
      <div className="flex items-start justify-between gap-2">
        <Link href={`/manager/queries/${r.id}`} className="font-semibold underline-offset-4 hover:underline">{r.name}</Link>
        <RepeatBadge stays={r.stays} short />
      </div>
      <p className="text-muted-foreground">{r.phoneE164 ? formatPhone(r.phoneE164) : "No phone yet"}</p>
      <p>{when(r)}</p>
      <p className="text-muted-foreground">{party(r)}{r.queryType ? ` · ${QUERY_TYPES[r.queryType as keyof typeof QUERY_TYPES] ?? r.queryType}` : ""}{r.occasion ? ` · ${r.occasion}` : ""}</p>
      {r.budgetPaise ? <p className="text-muted-foreground">Budget {formatINR(r.budgetPaise, { decimals: 0 })}</p> : null}
      <div className="flex flex-wrap items-center gap-1 text-xs">
        <span className="rounded bg-muted px-1.5 py-0.5">{SOURCES[r.sourceDetail as keyof typeof SOURCES] ?? r.channel.toLowerCase()}</span>
        {r.waitingMinutes !== null ? <span className="rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-900 dark:bg-red-950 dark:text-red-200">waiting {ago(r.waitingMinutes)}</span> : null}
        {r.nextFollowUpAt && (r.stage !== "WON" && r.stage !== "LOST") ? <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5", r.due ? "bg-amber-100 font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200" : "bg-muted")}><AlarmClock className="size-3" aria-hidden />{formatDateTime(r.nextFollowUpAt)}</span> : null}
        {r.assignee ? <span className="text-muted-foreground">· {r.assignee.displayName}</span> : null}
      </div>
      {r.stage === "LOST" && r.lostReason ? <p className="text-xs text-muted-foreground">Lost: {r.lostReason}</p> : null}
      {r.stage !== "WON" && r.stage !== "LOST" ? (
        <ActionForm action={moveCardAction.bind(null, r.id)} submitLabel="Move" className="flex items-end gap-2 space-y-0 [&>div:last-child]:shrink-0">
          <select name="stage" defaultValue={r.stage} aria-label="Stage" className="h-8 min-w-0 flex-1 rounded-md border bg-transparent px-2 text-xs">
            {STAGES.map((s) => <option key={s} value={s}>{s === "WON" ? "Converted (book)…" : s === "LOST" ? "Lost…" : STAGE_LABEL[s]}</option>)}
          </select>
        </ActionForm>
      ) : null}
    </li>
  );
}

// access: queryBoard / dueToday (crm.read); quick add and moves are guarded ops (crm.manage)
export default async function Queries({ searchParams }: PageProps<"/manager/queries">) {
  const sp = await searchParams;
  const view = sp.view === "list" ? "list" : "kanban";
  const one = (k: string) => (typeof sp[k] === "string" && sp[k] ? (sp[k] as string) : undefined);
  const filter = { stage: (one("stage") ?? (view === "kanban" ? "all" : "open")) as "open", source: one("source"), assignee: one("assignee"), q: one("q") };
  const board = await queryBoard.page(filter);
  const due = await dueToday.page();
  const href = (patch: Record<string, string>) => `/manager/queries?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([, v]) => typeof v === "string") as [string, string][]), ...patch })}`;

  return (
    <div className="space-y-4">
      <PageHeader title="Queries" subtitle="Every enquiry: website, WhatsApp, abandoned checkouts and calls. New → Contacted → Quoted → Negotiating → Converted / Lost." />

      <details open className="rounded-xl border-2 border-primary/30 bg-card p-4">
        <summary className="cursor-pointer text-base font-semibold">Quick add a call or DM</summary>
        <ActionForm action={quickAddAction} submitLabel="Add query" resetOnSuccess className="mt-3 space-y-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <Field name="phone" label="Phone" type="tel" inputMode="tel" required autoFocus placeholder="98xxx xxxxx" />
            <Field name="name" label="Name" placeholder="Optional" />
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">Came in by</legend>
              <div className="flex flex-wrap gap-1">
                {CHANNELS.map(([v, l], i) => (
                  <label key={v} className="cursor-pointer rounded-full border px-3 py-1.5 text-sm has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground">
                    <input type="radio" name="channel" value={v} defaultChecked={i === 0} className="sr-only" />{l}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <div className="grid gap-3 sm:grid-cols-5">
            <Field name="checkIn" label="Check-in" type="date" />
            <Field name="checkOut" label="Check-out" type="date" />
            <div className="pt-7"><Checkbox name="flexible" label="Flexible dates" /></div>
            <Field name="adults" label="Adults" inputMode="numeric" />
            <Field name="children" label="Children" inputMode="numeric" />
          </div>
          <details>
            <summary className="cursor-pointer text-sm text-muted-foreground">Type, budget, occasion, notes, assign</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <Select name="queryType" label="Type" options={Object.entries(QUERY_TYPES).map(([value, label]) => ({ value, label }))} />
              <Field name="budget" label="Budget (₹)" inputMode="decimal" />
              <Field name="occasion" label="Occasion" placeholder="Birthday, offsite…" />
              <Field name="email" label="Email" type="email" />
              <Select name="assignee" label="Assign to" options={[{ value: "", label: "Me" }, ...board.staff.map((m) => ({ value: m.id, label: m.displayName }))]} />
              <TextArea name="notes" label="Notes" className="sm:col-span-3" rows={2} />
            </div>
          </details>
        </ActionForm>
      </details>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border p-3"><p className="flex items-center gap-1 text-sm text-muted-foreground"><Clock className="size-4" aria-hidden />First response (median, 30 days)</p><p className="text-2xl font-semibold">{board.metrics.medianResponseMinutes === null ? "—" : ago(board.metrics.medianResponseMinutes)}</p></div>
        <div className="rounded-lg border p-3"><p className="text-sm text-muted-foreground">Not answered yet</p><p className={cn("text-2xl font-semibold", board.metrics.unanswered && "text-destructive")}>{board.metrics.unanswered}</p></div>
        <div className="rounded-lg border p-3"><p className="flex items-center gap-1 text-sm text-muted-foreground"><AlarmClock className="size-4" aria-hidden />Follow-ups due today</p><p className={cn("text-2xl font-semibold", due.length && "text-amber-700 dark:text-amber-400")}>{due.length}</p></div>
      </div>

      {due.length ? (
        <section className="rounded-lg border border-amber-500/50 bg-amber-50/60 p-3 dark:bg-amber-950/30">
          <h2 className="mb-2 text-sm font-semibold">Due today</h2>
          <ul className="grid gap-1 text-sm sm:grid-cols-2">
            {due.map((d) => (
              <li key={d.id} className="flex justify-between gap-2"><Link href={`/manager/queries/${d.id}`} className="font-medium underline-offset-4 hover:underline">{d.name}</Link><span className="text-muted-foreground">{formatDateTime(d.nextFollowUpAt!)}{d.assignee ? ` · ${d.assignee.displayName}` : ""}</span></li>
            ))}
          </ul>
        </section>
      ) : null}

      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        <input type="hidden" name="view" value={view} />
        <label className="space-y-1"><span className="text-muted-foreground">Search</span><input name="q" defaultValue={filter.q} placeholder="Name, phone or email" className="block h-9 w-56 rounded-md border bg-transparent px-3" /></label>
        <label className="space-y-1"><span className="text-muted-foreground">Source</span>
          <select name="source" defaultValue={filter.source ?? ""} className="block h-9 rounded-md border bg-transparent px-2"><option value="">Any</option>{Object.entries(SOURCES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <label className="space-y-1"><span className="text-muted-foreground">Assigned</span>
          <select name="assignee" defaultValue={filter.assignee ?? ""} className="block h-9 rounded-md border bg-transparent px-2"><option value="">Anyone</option><option value="me">Me</option><option value="none">Nobody</option>{board.staff.map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}</select>
        </label>
        {view === "list" ? (
          <label className="space-y-1"><span className="text-muted-foreground">Stage</span>
            <select name="stage" defaultValue={filter.stage} className="block h-9 rounded-md border bg-transparent px-2"><option value="open">Open</option><option value="all">All (60 days)</option>{STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</select>
          </label>
        ) : null}
        <button type="submit" className="h-9 rounded-md bg-primary px-3 font-medium text-primary-foreground">Filter</button>
        <div className="ml-auto inline-flex rounded-md border p-0.5">
          <Link href={href({ view: "kanban", stage: "all" })} aria-current={view === "kanban" ? "page" : undefined} className={cn("inline-flex items-center gap-1 rounded px-3 py-1.5", view === "kanban" && "bg-primary text-primary-foreground")}><Kanban className="size-4" aria-hidden />Board</Link>
          <Link href={href({ view: "list", stage: "open" })} aria-current={view === "list" ? "page" : undefined} className={cn("inline-flex items-center gap-1 rounded px-3 py-1.5", view === "list" && "bg-primary text-primary-foreground")}><List className="size-4" aria-hidden />List</Link>
        </div>
      </form>

      {view === "kanban" ? (
        <div className="-mx-4 overflow-x-auto px-4 pb-2 md:-mx-6 md:px-6">
          <div className="grid min-w-[72rem] grid-cols-6 gap-3">
            {STAGES.map((s) => {
              const list = board.rows.filter((r) => r.stage === s);
              return (
                <section key={s} aria-labelledby={`col-${s}`} className={cn("rounded-lg border-t-4 bg-muted/40 p-2", STAGE_TONE[s])}>
                  <h2 id={`col-${s}`} className="mb-2 flex justify-between px-1 text-sm font-semibold">{STAGE_LABEL[s]}<span className="text-muted-foreground">{list.length}</span></h2>
                  {list.length ? <ul className="space-y-2">{list.map((r) => <Card key={r.id} r={r} />)}</ul> : <p className="px-1 text-xs text-muted-foreground">None</p>}
                </section>
              );
            })}
          </div>
        </div>
      ) : board.rows.length === 0 ? <EmptyState>No queries match.</EmptyState> : (
        <Table>
          <TableHeader><TableRow><TableHead>Guest</TableHead><TableHead>Dates</TableHead><TableHead>Party</TableHead><TableHead>Source</TableHead><TableHead>Stage</TableHead><TableHead>Follow-up</TableHead><TableHead>Response</TableHead><TableHead>Assigned</TableHead></TableRow></TableHeader>
          <TableBody>
            {board.rows.map((r) => (
              <TableRow key={r.id} className={r.overdue ? "bg-amber-50/60 dark:bg-amber-950/20" : undefined}>
                <TableCell><Link href={`/manager/queries/${r.id}`} className="font-medium underline-offset-4 hover:underline">{r.name}</Link> <RepeatBadge stays={r.stays} short /><div className="text-xs text-muted-foreground">{r.phoneE164 ? formatPhone(r.phoneE164) : "—"}</div></TableCell>
                <TableCell className="whitespace-nowrap text-sm">{when(r)}</TableCell>
                <TableCell className="text-sm">{party(r)}</TableCell>
                <TableCell className="text-sm">{SOURCES[r.sourceDetail as keyof typeof SOURCES] ?? r.channel.toLowerCase()}</TableCell>
                <TableCell className="text-sm">{STAGE_LABEL[r.stage]}</TableCell>
                <TableCell className="text-sm">{r.nextFollowUpAt ? formatDateTime(r.nextFollowUpAt) : "—"}</TableCell>
                <TableCell className="text-sm">{r.responseMinutes !== null ? ago(r.responseMinutes) : r.waitingMinutes !== null ? <span className="text-destructive">waiting {ago(r.waitingMinutes)}</span> : "—"}</TableCell>
                <TableCell className="text-sm">{r.assignee?.displayName ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
