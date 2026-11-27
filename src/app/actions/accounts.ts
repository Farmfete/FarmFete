"use server";

import { revalidatePath } from "next/cache";
import { fields, runForm, type FormState } from "@/lib/forms";
import { rupeesToPaise } from "@/lib/format/money";
import {
  approveExpense, closeCashDay, createExpense, createTransfer, manualEntry, rejectExpense, reopenDays, reverseEntry, saveAccount, saveOtaRates,
} from "@/server/books/accounts";
import { ignoreStatementLine, importBankStatement, importRazorpaySettlements, matchStatementLine, unmatchStatementLine } from "@/server/books/recon";

const paise = (s: string) => {
  if (!s.trim()) return 0;
  try { return rupeesToPaise(s); } catch { return -1; } // the form's own check says "Enter an amount"
};
const refresh = () => revalidatePath("/manager/accounts", "layout");

export async function expenseAction(_p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "categoryAccountId", "description", "amount", "date", "paidFrom", "paidByMembershipId", "vendor", "billRef", "unitId", "noBillReason");
  const bill = form.get("bill");
  return runForm(() => createExpense.action({ ...v, amountPaise: paise(v.amount) }, bill instanceof File && bill.size ? bill : null), "Expense recorded.", refresh);
}

export async function approveExpenseAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  const cat = String(form.get("categoryAccountId") ?? "");
  return runForm(() => approveExpense.action(id, cat || undefined), "Approved and in the books.", refresh);
}

export async function rejectExpenseAction(id: string, _p: FormState, form: FormData): Promise<FormState> {
  return runForm(() => rejectExpense.action(id, String(form.get("reason") ?? "")), "Rejected.", refresh);
}

export async function transferAction(_p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "fromAccountId", "toAccountId", "amount", "date", "reference");
  return runForm(() => createTransfer.action({ ...v, amountPaise: paise(v.amount) }), "Transfer recorded.", refresh);
}

export async function closeDayAction(date: string, accountIds: string[], _p: FormState, form: FormData): Promise<FormState> {
  const counts = accountIds.map((id) => ({ accountId: id, countedPaise: paise(String(form.get(`count-${id}`) ?? "")), note: String(form.get(`note-${id}`) ?? "") }));
  if (accountIds.some((id) => !String(form.get(`count-${id}`) ?? "").trim())) return { error: "Enter the counted cash for every account (0 if empty)" };
  return runForm(() => closeCashDay.action({ date, counts }), `Closed ${date}. The day is locked.`, refresh);
}

export async function reopenAction(_p: FormState, form: FormData): Promise<FormState> {
  return runForm(() => reopenDays.action(String(form.get("from") ?? ""), String(form.get("reason") ?? "")), "Reopened.", refresh);
}

export async function reverseAction(entryId: string, _p: FormState, form: FormData): Promise<FormState> {
  return runForm(() => reverseEntry.action(entryId, String(form.get("reason") ?? "")), "Reversed. The reversal is dated today.", refresh);
}

export async function manualEntryAction(_p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "date", "memo", "kind");
  const lines = [0, 1, 2, 3, 4, 5].map((i) => ({ accountId: String(form.get(`acct-${i}`) ?? ""), debitPaise: paise(String(form.get(`dr-${i}`) ?? "")), creditPaise: paise(String(form.get(`cr-${i}`) ?? "")) })).filter((l) => l.accountId && (l.debitPaise || l.creditPaise));
  return runForm(() => manualEntry.action({ ...v, kind: v.kind as "MANUAL", lines }), "Entry posted.", refresh);
}

export async function accountAction(_p: FormState, form: FormData): Promise<FormState> {
  const v = fields(form, "id", "code", "name", "type", "subtype", "bankLast4");
  const holder = form.has("custodianMembershipId") ? { custodianMembershipId: String(form.get("custodianMembershipId") ?? "") } : {};
  return runForm(() => saveAccount.action({ ...v, ...holder, type: v.type as "ASSET", isActive: form.get("isActive") !== "off" }), "Saved.", refresh);
}

export async function otaRatesAction(_p: FormState, form: FormData): Promise<FormState> {
  const rates: Record<string, number> = {};
  for (const [k, v] of form.entries()) if (k.startsWith("rate-") && String(v).trim()) rates[k.slice(5)] = Math.round(Number(v) * 100);
  return runForm(() => saveOtaRates.action(rates), "Commission rates saved. They apply to OTA stays checking out from now.", refresh);
}

export async function bankImportAction(_p: FormState, form: FormData): Promise<FormState> {
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose the CSV file" };
  let msg = "";
  const r = await runForm(async () => importBankStatement.action(String(form.get("accountId") ?? ""), await file.text(), file.name), "Imported.", (d) => {
    msg = `${d.lines} line${d.lines === 1 ? "" : "s"} added${d.duplicates ? `, ${d.duplicates} already here` : ""}; ${d.matched} matched automatically.`;
    refresh();
  });
  return r?.ok ? { ok: true, message: msg } : r;
}

export async function razorpayImportAction(_p: FormState, form: FormData): Promise<FormState> {
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose the CSV file" };
  let msg = "";
  const r = await runForm(async () => importRazorpaySettlements.action(String(form.get("accountId") ?? ""), await file.text()), "Imported.", (d) => {
    msg = `${d.created} payout${d.created === 1 ? "" : "s"} posted${d.already ? `, ${d.already} already in` : ""}.${d.unknownCount ? ` ${d.unknownCount} payment${d.unknownCount === 1 ? "" : "s"} in the report have no receipt here: ${d.unknownPayments.slice(0, 5).join(", ")}.` : ""}`;
    refresh();
  });
  return r?.ok ? { ok: true, message: msg } : r;
}

export async function matchAction(lineId: string, journalLineIds: string[]): Promise<FormState> {
  return runForm(() => matchStatementLine.action(lineId, journalLineIds), "Matched.", refresh);
}
export async function unmatchAction(lineId: string): Promise<FormState> {
  return runForm(() => unmatchStatementLine.action(lineId), "Unmatched.", refresh);
}
export async function ignoreLineAction(lineId: string, _p: FormState, form: FormData): Promise<FormState> {
  return runForm(() => ignoreStatementLine.action(lineId, String(form.get("reason") ?? "")), "Marked as not for the books.", refresh);
}
