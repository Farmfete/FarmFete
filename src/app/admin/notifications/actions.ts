"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { checked, fields, runForm, type FormState } from "@/lib/forms";
import type { Channel } from "@/lib/notify/templates";
import { InvalidRequest } from "@/server/availability/engine";
import { previewDraft, saveGuestInfo, saveTemplate, setTemplateEnabled, syncWhatsAppApprovals, testSend } from "@/server/notify/admin";

const done = () => revalidatePath("/admin/notifications", "layout");

export async function saveTemplateAction(key: string, channel: Channel, _p: FormState, f: FormData): Promise<FormState> {
  const v = fields(f, "subject", "body", "providerTemplateName", "providerParams", "providerLanguage");
  return runForm(() => saveTemplate.action(key, channel, {
    subject: v.subject || undefined, body: v.body, providerTemplateName: v.providerTemplateName || undefined, providerParams: v.providerParams || undefined, providerLanguage: v.providerLanguage || "en",
  }), "Saved as a new version. New messages use it.", done);
}

export async function toggleTemplateAction(key: string, channel: Channel, enabled: boolean): Promise<FormState> {
  return runForm(() => setTemplateEnabled.action(key, channel, enabled), enabled ? "Switched on." : "Switched off. Messages are logged as skipped.", done);
}

export async function previewAction(key: string, channel: Channel, draft: { subject?: string; body: string }) {
  try {
    const r = await previewDraft.action(key, channel, draft);
    return r.ok ? { ok: true as const, ...r.data } : { ok: false as const, error: r.error };
  } catch (err) {
    if (err instanceof InvalidRequest || err instanceof ZodError) return { ok: false as const, error: err.message };
    throw err;
  }
}

export async function testSendAction(key: string, channel: Channel, _p: FormState, f: FormData): Promise<FormState> {
  const v = fields(f, "to", "subject", "body");
  return runForm(() => testSend.action(key, channel, { to: v.to, subject: v.subject || undefined, body: v.body }), `Test sent to ${v.to}.`, done);
}

export async function syncWhatsAppAction(): Promise<FormState> {
  let summary = "";
  const s = await runForm(() => syncWhatsAppApprovals.action(), "Synced.", (rows) => {
    const approved = rows.filter((r) => r.status === "approved").length;
    summary = `Synced with Meta: ${approved} of ${rows.length} templates approved.`;
  });
  done();
  return s?.ok ? { ok: true, message: summary } : s;
}

export async function guestInfoAction(_p: FormState, f: FormData): Promise<FormState> {
  const v = fields(f, "wifiName", "wifiPassword", "caretakerName", "caretakerPhone", "emergencyContacts", "whatToCarry", "directions", "brochureUrl", "rebookPromoCode", "emailFrom", "staffAlertsWhatsappE164", "alertEscalationMinutes", "digestHour");
  const opt = (s: string) => s || undefined;
  return runForm(() => saveGuestInfo.action({
    wifiName: opt(v.wifiName), wifiPassword: opt(v.wifiPassword), caretakerName: opt(v.caretakerName), caretakerPhone: opt(v.caretakerPhone), emergencyContacts: opt(v.emergencyContacts),
    whatToCarry: opt(v.whatToCarry), directions: opt(v.directions), brochureUrl: v.brochureUrl, rebookPromoCode: opt(v.rebookPromoCode), emailFrom: v.emailFrom,
    staffAlertsWhatsappE164: opt(v.staffAlertsWhatsappE164), alertEscalationMinutes: v.alertEscalationMinutes, digestHour: v.digestHour, marketingEnabled: checked(f, "marketingEnabled"),
  }), "Saved.", done);
}
