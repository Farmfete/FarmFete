"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { InvalidRequest } from "@/server/availability/engine";
import { cancelMine, quoteMyChange, requestChange, submitPreArrival, type PreArrival } from "@/server/guest/self-service";
import type { ChangeWanted } from "@/server/bookings/changes-core";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

/** Turns domain errors into a message for the form; access errors come back from `.action` already. */
async function run<T>(fn: () => Promise<{ ok: true; data: T } | { ok: false; error: string }>): Promise<Result<T>> {
  try {
    const r = await fn();
    return r.ok ? { ok: true, data: r.data } : { ok: false, error: r.error };
  } catch (err) {
    if (err instanceof InvalidRequest) return { ok: false, error: err.message };
    if (err instanceof ZodError) return { ok: false, error: err.issues[0]?.message ?? "Check the form and try again" };
    throw err;
  }
}

export async function savePreArrival(code: string, form: FormData) {
  const data = JSON.parse(String(form.get("data") ?? "{}")) as PreArrival;
  const files = data.guests.map((_, i) => { const f = form.get(`id-${i}`); return f instanceof File && f.size > 0 ? f : null; });
  const r = await run(() => submitPreArrival.action(code, data, files));
  if (r.ok) revalidatePath(`/guest/b/${code}`);
  return r;
}

export async function priceMyChange(code: string, wanted: ChangeWanted) {
  return run(() => quoteMyChange.action(code, wanted));
}

export async function sendChangeRequest(code: string, wanted: ChangeWanted, note: string) {
  const r = await run(() => requestChange.action(code, wanted, note));
  if (r.ok) revalidatePath(`/guest/b/${code}`);
  return r;
}

export async function confirmCancel(code: string, expectRefundPaise: number, reason: string) {
  const r = await run(() => cancelMine.action(code, expectRefundPaise, reason));
  if (r.ok) revalidatePath(`/guest/b/${code}`);
  return r;
}
