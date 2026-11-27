import { currentActor } from "@/lib/access/guard";
import { staffWords } from "@/lib/i18n/server";
import { INCIDENT_WORD, pick } from "@/lib/i18n/staff";
import { incidentAction } from "@/app/actions/staff";
import { arrivalsBoard, incidentLog } from "@/server/caretaker/desk";
import { BigForm, Choice, PhotoInput } from "@/components/staff/client";

const KINDS = ["DAMAGE", "POWER", "WATER", "MEDICAL", "NOISE_RULES", "SAFETY", "GUEST_COMPLAINT", "LOST_FOUND", "OTHER"] as const;

// access: incidentLog (proves the caller may report); posts to reportIncident (maintenance.report / booking.checkin)
export default async function NewIncident({ searchParams }: PageProps<"/staff/incidents/new">) {
  const sp = await searchParams;
  await incidentLog.page(1);
  const { lang, w } = await staffWords();
  const actor = await currentActor();
  const board = actor.kind === "staff" && actor.permissions.has("booking.checkin") ? await arrivalsBoard.page(0) : null;
  const guests = board ? [...board.inHouse, ...board.arrivals] : [];
  const kind = typeof sp.kind === "string" && (KINDS as readonly string[]).includes(sp.kind) ? sp.kind : "OTHER";
  const booking = typeof sp.booking === "string" ? sp.booking.toUpperCase() : "";
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{w("in.new")}</h1>
      <BigForm action={incidentAction} submit={w("in.send")}>
        <Choice name="kind" value={kind} options={KINDS.map((k) => ({ value: k, label: pick(lang, INCIDENT_WORD[k]) }))} />
        <label className="block space-y-1"><span className="font-medium">{w("in.what")}</span><textarea name="description" required className="min-h-28 w-full rounded-xl border-2 bg-card p-3 text-lg" /></label>
        {guests.length ? (
          <label className="block space-y-1">
            <span className="font-medium">{w("in.which")}</span>
            <select name="bookingCode" defaultValue={booking} className="h-14 w-full rounded-xl border-2 bg-card px-3 text-lg">
              <option value="">—</option>
              {guests.map((g) => <option key={g.code} value={g.code}>{g.name} · {g.units.join(", ")}</option>)}
            </select>
          </label>
        ) : <input type="hidden" name="bookingCode" value="" />}
        <label className="flex min-h-14 items-center gap-3 rounded-xl border-2 bg-card px-3 text-base font-medium">
          <input type="checkbox" name="severity" value="HIGH" className="size-6 accent-destructive" /> {w("in.urgent")}
        </label>
        <PhotoInput name="photos" label={w("co.photos")} multiple />
      </BigForm>
    </div>
  );
}
