"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fields, runForm, type FormState } from "@/lib/forms";
import { rupeesToPaise } from "@/lib/format/money";
import { LANG_COOKIE } from "@/lib/i18n/staff";
import { recordPayment } from "@/server/bookings/backoffice-money";
import {
  addExtra, addIdPhoto, completeCheckIn, completeCheckOut, confirmIds, extraMeal, recordHeadcount, reportDamage, reportIncident, resolveIncident, saveInspection,
  settleDeposit, submitCashCount, tellManager, NOTES,
} from "@/server/caretaker/desk";
import { submitPurchase } from "@/server/kitchen/panel";
import { confirmHandover, handOver, submitSpend } from "@/server/caretaker/money";
import { reportReadiness, resolveRoomReport } from "@/server/caretaker/rooms";
import { approveExpense, rejectExpense } from "@/server/books/accounts";
import { staffLang } from "@/lib/i18n/server";
import { after } from "next/server";
import { flushNotifications } from "@/jobs/notifications";
import { assignTask, reviewTask, submitTask } from "@/server/tasks/assign";
import { saveSop } from "@/server/staff/sops";
import { setTaskState } from "@/server/bookings/backoffice";
import { myProfile } from "@/server/me/profile";

const paise = (s: string) => (s.trim() ? rupeesToPaise(s) : 0);
const files = (form: FormData, name: string) => form.getAll(name).filter((f): f is File => f instanceof File && f.size > 0);
const ct = (code: string) => () => {
  revalidatePath(`/staff/caretaker/${code}/checkin`);
  revalidatePath(`/staff/caretaker/${code}/checkout`);
  revalidatePath("/staff/caretaker");
};

/** Hindi / English. Checks the caller is signed-in staff (myProfile is people.self). */
export async function setLangAction(lang: "en" | "hi"): Promise<FormState> {
  return runForm(() => myProfile.action(), lang === "hi" ? "हिंदी" : "English", async () => {
    (await cookies()).set(LANG_COOKIE, lang === "hi" ? "hi" : "en", { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
    revalidatePath("/staff", "layout");
  });
}

// ── check-in ────────────────────────────────────────────────────────────────

export async function confirmIdsAction(code: string, _p: FormState, form: FormData): Promise<FormState> {
  const ids = form.getAll("doc").map(String);
  return runForm(() => confirmIds.action(code, ids, String(form.get("note") ?? "")), "✓", ct(code));
}

export async function idPhotoAction(code: string, _p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "guest", "newGuestName", "idType", "idLast4");
  const f = form.get("photo");
  return runForm(
    () => addIdPhoto.action(code, { bookingGuestId: v.guest && v.guest !== "new" ? v.guest : undefined, newGuestName: v.guest === "new" ? v.newGuestName : undefined, idType: v.idType as "AADHAAR", idLast4: v.idLast4 }, f instanceof File ? f : null),
    "✓", ct(code),
  );
}

export async function headcountAction(code: string, _p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "adults", "pets");
  const ages = form.getAll("childAge").map((x) => Number(x)).filter((n) => Number.isInteger(n));
  let note = "✓";
  const r = await runForm(() => recordHeadcount.action(code, { adults: Number(v.adults), childAges: ages, pets: Number(v.pets || 0) }), "✓", (d) => {
    if (d.changed && d.chargePaise) note = `+ ₹${Math.round(d.chargePaise / 100).toLocaleString("en-IN")}`;
    else if (d.changed) note = d.note ?? "Manager told";
    ct(code)();
  });
  return r?.ok ? { ok: true, message: note } : r;
}

export async function collectAction(code: string, _p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "purpose", "method", "amount", "utr", "cashAccount", "bankAccount");
  const upi = v.method === "UPI_TO_BANK";
  return runForm(
    () => recordPayment.action(code, { purpose: v.purpose as "STAY", amountPaise: paise(v.amount), method: upi ? "UPI_TO_BANK" : "CASH", accountId: upi ? v.bankAccount : v.cashAccount, reference: upi ? v.utr.replace(/\s/g, "") : undefined }),
    "✓", ct(code),
  );
}

export async function checkInAction(code: string): Promise<FormState> {
  return runForm(() => completeCheckIn.action(code), "✓", () => { ct(code)(); redirect(`/staff/caretaker?done=${code}`); });
}

// ── check-out ───────────────────────────────────────────────────────────────

export async function inspectionAction(code: string, _p: FormState, form: FormData): Promise<FormState> {
  const results: Record<string, "ok" | "issue"> = {};
  for (const [k, v] of form.entries()) if (k.startsWith("item:") && (v === "ok" || v === "issue")) results[k.slice(5)] = v;
  return runForm(() => saveInspection.action(code, results, String(form.get("note") ?? "")), "✓", ct(code));
}

export async function damageAction(code: string, _p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "description", "amount");
  return runForm(() => reportDamage.action(code, { description: v.description, amountPaise: paise(v.amount) }, files(form, "photos")), "✓", ct(code));
}

export async function depositAction(code: string, _p: FormState, form: FormData): Promise<FormState> {
  const rest = form.get("rest") === "MANAGER" ? "MANAGER" : "CASH";
  return runForm(() => settleDeposit.action(code, { deduct: form.get("deduct") === "on", rest }), "✓", ct(code));
}

export async function checkOutAction(code: string): Promise<FormState> {
  return runForm(() => completeCheckOut.action(code), "✓", () => { ct(code)(); redirect(`/staff/caretaker?done=${code}`); });
}

// ── extras ──────────────────────────────────────────────────────────────────

export async function addExtraAction(code: string, addOnId: string, _p: FormState, form: FormData): Promise<FormState> {
  const qty = Number(form.get("qty") ?? 1);
  return runForm(() => addExtra.action(code, addOnId, qty), "✓", ct(code));
}

export async function extraMealAction(code: string, _p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "date", "mealType", "adults", "children", "note");
  return runForm(() => extraMeal.action(code, { date: v.date, mealType: v.mealType as "DINNER", adults: Number(v.adults || 0), children: Number(v.children || 0), note: v.note || undefined }), "✓", ct(code));
}

// ── incidents, manager, tasks, cash ─────────────────────────────────────────

export async function incidentAction(_p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "kind", "severity", "bookingCode", "description");
  return runForm(
    () => reportIncident.action({ kind: v.kind as "OTHER", severity: (v.severity || "NORMAL") as "NORMAL", bookingCode: v.bookingCode, description: v.description }, files(form, "photos")),
    "✓", () => { revalidatePath("/staff/incidents"); redirect("/staff/incidents?sent=1"); },
  );
}

export async function resolveIncidentAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  return runForm(() => resolveIncident.action(id, String(form.get("resolution") ?? "")), "✓", () => revalidatePath("/staff/incidents"));
}

export async function tellManagerAction(_p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "text", "booking");
  return runForm(() => tellManager.action(v.text, v.booking || null), "✓");
}

export async function taskAction(taskId: string, state: "IN_PROGRESS" | "SUBMITTED"): Promise<FormState> {
  return runForm(() => setTaskState.action(taskId, state), "✓", () => revalidatePath("/staff/tasks"));
}

const rs = (p: number) => `₹${Math.round(Math.abs(p) / 100).toLocaleString("en-IN")}`;

/** Saves the count and says plainly what happened: counted, expected, and whether it matched. */
export async function cashCountAction(_p: FormState, form: FormData): Promise<FormState> {
  const notes = Object.fromEntries(NOTES.map((n) => [String(n), Number(form.get(`n${n}`) ?? 0) || 0]));
  const hi = (await staffLang()) === "hi";
  let msg = "✓";
  const r = await runForm(() => submitCashCount.action({ notes, coinsPaise: paise(String(form.get("coins") ?? "")), note: String(form.get("note") ?? "") || undefined }), "✓", (d) => {
    const v = d.variancePaise;
    msg = hi
      ? `गिनती सेव हो गई। आपने ${rs(d.countedPaise)} गिने; हिसाब से ${rs(d.expectedPaise)} होना चाहिए। ${v === 0 ? "बिल्कुल मिल गया।" : `${rs(v)} ${v < 0 ? "कम" : "ज़्यादा"} है; मैनेजर को बता दिया गया है।`}`
      : `Count saved. You counted ${rs(d.countedPaise)}; the books say ${rs(d.expectedPaise)}. ${v === 0 ? "It matches." : `${v < 0 ? "Short" : "Over"} by ${rs(v)}; the manager has been told. You can count again to correct it.`}`;
    revalidatePath("/staff/cash");
  });
  return r?.ok ? { ok: true, message: msg } : r;
}

export async function spendAction(_p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "categoryAccountId", "description", "amount", "paidFrom", "vendor", "unitId", "date", "noBillReason", "requestKey");
  const bill = form.get("bill");
  const hi = (await staffLang()) === "hi";
  return runForm(
    () => submitSpend.action({ ...v, amountPaise: paise(v.amount), paidFrom: v.paidFrom as "CASH_BOX" }, bill instanceof File && bill.size ? bill : null),
    hi ? "सेव हो गया। मैनेजर मंज़ूर करेंगे।" : "Saved. It goes to the manager for approval.", () => revalidatePath("/staff/cash"),
  );
}

export async function handoverAction(_p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "toAccountId", "amount", "note", "requestKey");
  const hi = (await staffLang()) === "hi";
  return runForm(() => handOver.action({ toAccountId: v.toAccountId, amountPaise: paise(v.amount), note: v.note, requestKey: v.requestKey }),
    hi ? "सेव हो गया। मैनेजर पुष्टि करेंगे।" : "Saved. The manager will confirm they received it.", () => revalidatePath("/staff/cash"));
}

export async function roomAction(unitId: string, _p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "status", "note");
  return runForm(() => reportReadiness.action(unitId, { status: v.status as "READY", note: v.note }, files(form, "photos")), "✓", () => { revalidatePath("/staff/rooms"); revalidatePath("/staff/approvals"); });
}

// ── manager review ─────────────────────────────────────────────────────────

const review = () => { revalidatePath("/staff/approvals"); revalidatePath("/admin"); };
export async function approveSpendAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  return runForm(() => approveExpense.action(id, String(form.get("categoryAccountId") ?? "") || undefined), "Approved: in the books.", review);
}
export async function rejectSpendAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  return runForm(() => rejectExpense.action(id, String(form.get("reason") ?? "")), "Rejected.", review);
}
export async function confirmHandoverAction(id: string, received: boolean, _p: FormState, form: FormData): Promise<FormState> {
  return runForm(() => confirmHandover.action(id, received, String(form.get("note") ?? "")), received ? "Confirmed: moved in the books." : "Marked as disputed.", review);
}
export async function resolveRoomAction(id: string, _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => resolveRoomReport.action(id), "Marked fixed.", () => { review(); revalidatePath("/staff/rooms"); });
}

// ── kitchen ─────────────────────────────────────────────────────────────────

export async function purchaseAction(_p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "vendor", "description", "amount", "paidBy", "billDate", "noBillReason", "requestKey");
  const bill = form.get("bill");
  return runForm(
    () => submitPurchase.action({ vendor: v.vendor, description: v.description, amountPaise: paise(v.amount), paidBy: v.paidBy as "MY_MONEY", billDate: v.billDate, noBillReason: v.noBillReason, requestKey: v.requestKey }, bill instanceof File && bill.size ? bill : null),
    "✓", () => revalidatePath("/staff/kitchen/purchases"),
  );
}

// ── Owner: SOP editor ───────────────────────────────────────────────────────

export async function saveSopAction(id: string | null, _p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "key", "titleEn", "titleHi", "stepsEn", "stepsHi", "sortOrder", "calls");
  const callWho = v.calls.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    // "Label | लेबल | MANAGER" or "Label | लेबल | 108"
    const [label, labelHi, who] = l.split("|").map((x) => x.trim());
    const role = who === "MANAGER" || who === "OWNER_ADMIN" || who === "GUEST" ? (who as "MANAGER" | "OWNER_ADMIN" | "GUEST") : undefined;
    return { label, labelHi: labelHi || undefined, role, phone: role ? undefined : who || undefined };
  });
  return runForm(
    () => saveSop.action({
      id: id ?? undefined, key: v.key, titleEn: v.titleEn, titleHi: v.titleHi, stepsEn: v.stepsEn, stepsHi: v.stepsHi, callWho,
      actions: form.getAll("actions").map(String), roles: form.getAll("roles").map(String) as "MANAGER"[], isActive: form.get("isActive") === "on", sortOrder: Number(v.sortOrder || 500),
    }),
    "Saved.", () => { revalidatePath("/admin/sops"); revalidatePath("/staff/sop", "layout"); },
  );
}

// ── assigned tasks ───────────────────────────────────────────────────────────

/** Alerts go out straight away (not at the next scheduled run). */
const sendNow = () => after(async () => { try { await flushNotifications(); } catch (e) { console.error("[tasks] flush failed", e); } });
const taskPaths = () => { revalidatePath("/staff/tasks"); revalidatePath("/staff/approvals"); revalidatePath("/manager/tasks"); };

export async function assignTaskAction(_p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "assigneeMembershipId", "title", "notes", "unitId", "dueDate", "dueTime", "priority");
  let who = "";
  const r = await runForm(() => assignTask.action({ ...v, priority: (v.priority || "NORMAL") as "NORMAL", photoRequired: form.get("photoRequired") === "on" }), "", (d) => { who = d.assignee; taskPaths(); sendNow(); });
  return r?.ok ? { ok: true, message: `Assigned to ${who}. They've been notified.` } : r;
}

export async function submitTaskAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  const hi = (await staffLang()) === "hi";
  return runForm(() => submitTask.action(id, { note: String(form.get("note") ?? "") }, files(form, "photos")), hi ? "भेज दिया। मैनेजर जाँचेंगे।" : "Sent for checking.", () => { taskPaths(); sendNow(); });
}

export async function reviewTaskAction(id: string, decision: "approve" | "reopen", _p: FormState, form: FormData): Promise<FormState> {
  return runForm(() => reviewTask.action(id, { decision, note: String(form.get("note") ?? "") }), decision === "approve" ? "Approved." : "Sent back. They've been notified.", () => { taskPaths(); sendNow(); });
}
