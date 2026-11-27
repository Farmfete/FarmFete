"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checked, fields, runForm, type FormState } from "@/lib/forms";
import { rupeesToPaise } from "@/lib/format/money";
import { addDays, todayLocal, zonedToInstant } from "@/lib/format/dates";
import { GatewayError, PaymentsNotConfigured } from "@/server/payments/gateway";
import { logContact, moveQuery, quickAddQuery, sendQuote, setFollowUp, updateQuery, type Stage } from "@/server/crm/queries";
import { addClientNote, mergeClients, setMarketing, updateClient } from "@/server/crm/clients";

const paise = (s: string) => (s.trim() ? rupeesToPaise(s) : undefined);
const num = (s: string) => (s.trim() ? Number(s) : undefined);
const refreshQueries = (id?: string) => () => {
  revalidatePath("/manager/queries");
  if (id) revalidatePath(`/manager/queries/${id}`);
};

async function guarded(fn: () => Promise<FormState>): Promise<FormState> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof PaymentsNotConfigured) return { error: err.message };
    if (err instanceof GatewayError) return { error: `Razorpay said: ${err.message.replace(/^Razorpay [A-Z]+ \S+: /, "")}` };
    throw err;
  }
}

// ── queries ─────────────────────────────────────────────────────────────────

export async function quickAddAction(_p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "phone", "name", "channel", "checkIn", "checkOut", "adults", "children", "queryType", "budget", "occasion", "notes", "assignee", "email");
  let id = "";
  const r = await runForm(
    () => quickAddQuery.action({
      phone: v.phone, name: v.name, channel: (v.channel || "PHONE") as "PHONE", checkIn: v.checkIn, checkOut: v.checkOut, flexible: checked(form, "flexible"),
      adults: num(v.adults), children: num(v.children), queryType: (v.queryType || "STAY") as "STAY", budgetPaise: paise(v.budget), occasion: v.occasion, notes: v.notes,
      assignee: v.assignee || undefined, email: v.email,
    }),
    "Query added.", (d) => { id = d.id; refreshQueries()(); },
  );
  return r?.ok ? { ok: true, message: `Query added. ${id ? "Open it to quote." : ""}` } : r;
}

export async function updateQueryAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "name", "email", "checkIn", "checkOut", "adults", "children", "queryType", "budget", "occasion", "notes", "assignee");
  return runForm(() => updateQuery.action(id, {
    name: v.name || undefined, email: v.email, checkIn: v.checkIn, checkOut: v.checkOut, flexible: checked(form, "flexible"), adults: num(v.adults) ?? 0, children: num(v.children) ?? 0,
    queryType: (v.queryType || undefined) as "STAY" | undefined, budgetPaise: paise(v.budget) ?? 0, occasion: v.occasion, notes: v.notes, assignee: v.assignee,
  }), "Saved.", refreshQueries(id));
}

export async function moveQueryAction(id: string, stage: Stage, _p: FormState, form: FormData): Promise<FormState> {
  return runForm(() => moveQuery.action(id, stage, String(form.get("lostReason") ?? "") || undefined), "Moved.", refreshQueries(id));
}

/** Kanban card: stage picked from a select. */
export async function moveCardAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  const stage = String(form.get("stage") ?? "") as Stage;
  if (stage === "WON") redirect(`/manager/bookings/new?enquiry=${id}`);
  if (stage === "LOST") redirect(`/manager/queries/${id}#lost`);
  return runForm(() => moveQuery.action(id, stage), "Moved.", refreshQueries(id));
}

export async function followUpAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  const when = String(form.get("when") ?? "");
  const note = String(form.get("note") ?? "") || undefined;
  const now = Date.now();
  const at =
    when === "1h" ? new Date(now + 3_600_000)
    : when === "3h" ? new Date(now + 3 * 3_600_000)
    : when === "tomorrow" ? zonedToInstant(addDays(todayLocal(), 1), "10:00")
    : when === "3d" ? zonedToInstant(addDays(todayLocal(), 3), "10:00")
    : when === "clear" ? null
    : String(form.get("at") ?? "") ? zonedToInstant(String(form.get("at")).slice(0, 10), String(form.get("at")).slice(11, 16) || "10:00")
    : undefined;
  if (at === undefined) return { error: "Pick when to follow up" };
  return runForm(() => setFollowUp.action(id, at, note), at ? "Reminder set." : "Reminder cleared.", refreshQueries(id));
}

export async function logContactAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  const how = (String(form.get("how") ?? "call") as "call" | "whatsapp" | "email");
  return runForm(() => logContact.action(id, how, String(form.get("note") ?? "") || undefined), "Logged.", refreshQueries(id));
}

export async function sendQuoteAction(id: string, unitId: string, _p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "checkIn", "checkOut", "adults", "children", "mealPlan", "discount", "discountReason", "plan", "email", "validDays");
  const channels = form.getAll("channels").map(String) as ("WHATSAPP" | "EMAIL")[];
  let msg = "Quote sent.";
  const r = await guarded(() => runForm(
    () => sendQuote.action(id, {
      unitId, checkIn: v.checkIn, checkOut: v.checkOut, adults: Number(v.adults || 2), children: Number(v.children || 0), mealPlan: v.mealPlan,
      discountPaise: paise(v.discount) ?? 0, discountReason: v.discountReason || undefined, hold: checked(form, "hold"), plan: (v.plan || "ADVANCE") as "ADVANCE",
      channels, email: v.email, validDays: Number(v.validDays || 3),
    }),
    "Quote sent.", (d) => { msg = d.bookingCode ? `Quote sent. Dates held as ${d.bookingCode} with a pay-now link.` : "Quote sent."; refreshQueries(id)(); },
  ));
  return r?.ok ? { ok: true, message: msg } : r;
}

// ── clients ─────────────────────────────────────────────────────────────────

export async function updateClientAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "firstName", "lastName", "email", "city", "companyName", "gstin", "birthday", "anniversary", "blockedReason", "otherTags");
  const tags = [...form.getAll("tags").map(String), ...v.otherTags.split(",").map((t) => t.trim()).filter(Boolean)];
  return runForm(() => updateClient.action(id, { ...v, tags }), "Saved.", () => revalidatePath(`/manager/clients/${id}`));
}

export async function marketingAction(id: string, channel: "WHATSAPP" | "EMAIL", optIn: boolean): Promise<FormState> {
  return runForm(() => setMarketing.action(id, channel, optIn), optIn ? "Opted in." : "Opted out.", () => revalidatePath(`/manager/clients/${id}`));
}

export async function clientNoteAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  return runForm(() => addClientNote.action(id, String(form.get("body") ?? ""), checked(form, "pinned")), "Note added.", () => revalidatePath(`/manager/clients/${id}`));
}

export async function mergeAction(keepId: string, dropId: string): Promise<FormState> {
  return runForm(() => mergeClients.action(keepId, dropId), "Merged.", () => {
    revalidatePath("/manager/clients", "layout");
    redirect(`/manager/clients/${keepId}?merged=1`);
  });
}
