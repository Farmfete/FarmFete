import { roomsReadiness, READINESS_STATES } from "@/server/caretaker/rooms";
import { staffWords } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/format/dates";
import { roomAction } from "@/app/actions/staff";
import { BigForm, PhotoInput } from "@/components/staff/client";
import { cn } from "@/lib/utils";

// access: roomsReadiness (booking.checkin); posts to reportReadiness (booking.checkin)
export default async function Rooms() {
  const units = await roomsReadiness.page();
  const { w } = await staffWords();
  const word = (s: string) => w(`rooms.${s}` as "rooms.READY");
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{w("rooms.title")}</h1>
      <p className="text-muted-foreground">{w("rooms.explain")}</p>
      {units.map((u) => (
        <section key={u.id} className="space-y-3 rounded-2xl border-2 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold">{u.name}</h2>
            <span className={cn("rounded-full px-3 py-1 text-sm font-semibold", u.readiness === "READY" ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900")}>{word(u.readiness)}</span>
          </div>
          {u.open.map((r) => (
            <div key={r.id} className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
              <p className="font-medium">{w("rooms.open")}: {r.note}</p>
              <p className="text-xs">{r.reportedBy.displayName} · {formatDateTime(r.createdAt)}</p>
              {r.mediaIds.length ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element -- private photo through a guarded route */}
                  {r.mediaIds.map((m) => <a key={m} href={`/staff/rooms/photo/${m}`} target="_blank" rel="noreferrer"><img src={`/staff/rooms/photo/${m}`} alt="" className="size-16 rounded object-cover" /></a>)}
                </div>
              ) : null}
            </div>
          ))}
          <details>
            <summary className="flex min-h-12 cursor-pointer items-center justify-center rounded-xl border-2 text-base font-semibold">{w("rooms.set")}</summary>
            <BigForm action={roomAction.bind(null, u.id)} submit={w("rooms.save")} reset className="mt-3">
              <fieldset className="grid gap-2"><legend className="mb-1 font-medium">{w("rooms.status")}</legend>
                {READINESS_STATES.map((s) => (
                  <label key={s} className="flex min-h-14 items-center gap-3 rounded-xl border-2 bg-card px-3 text-base font-semibold has-[:checked]:border-primary has-[:checked]:bg-primary/10">
                    <input type="radio" name="status" value={s} defaultChecked={s === (u.readiness === "READY" ? "MAINTENANCE_BLOCKED" : "READY")} className="size-5" />{word(s)}
                  </label>
                ))}
              </fieldset>
              <label className="block space-y-1"><span className="font-medium">{w("rooms.note")}</span><textarea name="note" rows={3} maxLength={600} className="w-full rounded-xl border-2 bg-card p-3 text-lg" /></label>
              <PhotoInput name="photos" label={w("rooms.photos")} multiple />
            </BigForm>
          </details>
        </section>
      ))}
    </div>
  );
}
