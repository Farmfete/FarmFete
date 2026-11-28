"use server";

import { revalidatePath, updateTag } from "next/cache";
import { checked, fields, runForm, type FormState } from "@/lib/forms";
import {
  addStayRule, bulkEditRates, deleteRule, deleteSeason, loadHolidays, saveDiscountCap, savePromo, saveRatePlan, saveRule, saveSeason,
  saveUnitRate, setStayRuleActive,
  applyWeekChange,
} from "@/server/pricing/admin";

// Owner-only: every op here is guarded by pricing.manage and audited.
const done = () => {
  revalidatePath("/admin/pricing", "layout");
  updateTag("pricing"); // website "from ₹X" and the night strip
};
const nums = (f: FormData, name: string) => f.getAll(name).map(String);

export async function unitRateAction(unitId: string, kind: "STAY" | "DAY_EVENT", _p: FormState, f: FormData): Promise<FormState> {
  return runForm(() => saveUnitRate.action({ unitId, kind, ...fields(f, "base", "fri", "sat", "sun", "extraAdult", "extraChild", "pet", "floor", "ceiling") }), "Rates saved. Existing holds and bookings keep their price.", done);
}
export async function ratePlanAction(id: string, _p: FormState, f: FormData): Promise<FormState> {
  return runForm(() => saveRatePlan.action({ id, ...fields(f, "name", "adjust"), isActive: checked(f, "isActive") }), "Saved.", done);
}
export async function ruleAction(id: string | null, kind: string, _p: FormState, f: FormData): Promise<FormState> {
  const v = fields(f, "name", "adjust", "threshold", "days", "minNights", "minStays", "channel");
  return runForm(() => saveRule.action({ ...v, id: id ?? undefined, kind: kind as "OCCUPANCY", channel: v.channel as "DIRECT", isActive: checked(f, "isActive") }), "Saved.", done);
}
export async function deleteRuleAction(id: string, _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => deleteRule.action(id), "Tier removed.", done);
}
export async function capAction(_p: FormState, f: FormData): Promise<FormState> {
  return runForm(() => saveDiscountCap.action({ cap: String(f.get("cap") ?? "") }), "Saved.", done);
}
export async function seasonAction(id: string | null, _p: FormState, f: FormData): Promise<FormState> {
  const v = fields(f, "name", "kind", "firstNight", "lastNight", "unitId", "adjustType", "value", "priority", "minNights", "note");
  return runForm(
    () => saveSeason.action({ ...v, id: id ?? undefined, kind: v.kind as "PEAK", adjustType: v.adjustType as "PERCENT", isActive: checked(f, "isActive") }),
    id ? "Saved." : "Season added.",
    done,
  );
}
export async function deleteSeasonAction(id: string, _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => deleteSeason.action(id), "Removed.", done);
}
export async function holidaysAction(_p: FormState, _f: FormData): Promise<FormState> {
  let added = 0;
  const s = await runForm(() => loadHolidays.action(), "", (r) => { added = r.added; done(); });
  return s?.ok ? { ok: true, message: added ? `Added ${added} holiday${added === 1 ? "" : "s"}.` : "All 2026–2027 holidays are already loaded." } : s;
}
export async function stayRuleAction(_p: FormState, f: FormData): Promise<FormState> {
  return runForm(
    () => addStayRule.action({
      ...fields(f, "name", "unitId", "firstNight", "lastNight", "minNights", "reason"),
      weekdays: nums(f, "weekdays"), closedToArrival: checked(f, "closedToArrival"), closedToDeparture: checked(f, "closedToDeparture"),
    }),
    "Rule added.",
    done,
  );
}
export async function stayRuleToggleAction(id: string, isActive: boolean, _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => setStayRuleActive.action(id, isActive), isActive ? "Switched on." : "Switched off.", done);
}
export async function bulkAction(_p: FormState, f: FormData): Promise<FormState> {
  const v = fields(f, "firstNight", "lastNight", "action", "value", "reason");
  let changed = 0;
  const s = await runForm(
    () => bulkEditRates.action({ ...v, action: v.action as "set", unitIds: nums(f, "unitIds"), weekdays: nums(f, "weekdays") }),
    "",
    (r) => { changed = r.changed; done(); },
  );
  return s?.ok ? { ok: true, message: `${changed} night${changed === 1 ? "" : "s"} updated. Existing holds and bookings keep their price.` } : s;
}
export async function promoAction(id: string | null, _p: FormState, f: FormData): Promise<FormState> {
  const v = fields(f, "code", "description", "type", "value", "maxDiscount", "validFrom", "validTo", "stayFrom", "stayTo", "maxUses", "minNights");
  return runForm(
    () => savePromo.action({ ...v, id: id ?? undefined, type: v.type as "PERCENT", channels: nums(f, "channels") as ("DIRECT" | "OTA" | "CORPORATE")[], isActive: checked(f, "isActive") }),
    id ? "Saved." : "Promo code created.",
    done,
  );
}

export async function weekChangeAction(_p: FormState, f: FormData): Promise<FormState> {
  const v = fields(f, "mode", "adjustType", "value", "minNights", "unitId");
  const unitIds = f.get("allVillas") === "on" ? f.getAll("allUnitIds").map(String) : [v.unitId];
  let msg = "";
  const r = await runForm(
    () => applyWeekChange.action({ unitIds, mondays: f.getAll("monday").map(String), mode: v.mode as "set", adjustType: v.adjustType as "PERCENT", value: v.value, minNights: v.minNights }),
    "", (d) => { msg = `${v.mode === "clear" ? "Removed the change from" : "Set the change for"} ${d.weeks} week${d.weeks === 1 ? "" : "s"}${d.villas > 1 ? ` in ${d.villas} villas` : ""}.`; done(); revalidatePath("/admin/pricing/weeks"); },
  );
  return r?.ok ? { ok: true, message: msg } : r;
}
