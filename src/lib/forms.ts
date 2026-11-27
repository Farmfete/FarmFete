import "server-only";
import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import type { ActionResult } from "@/lib/access/guard";
import { InvalidRequest, Unavailable } from "@/server/availability/engine";

/** What every form action returns to <ActionForm>. */
export type FormState = { ok?: boolean; message?: string; error?: string; fieldErrors?: Record<string, string> } | undefined;

/**
 * Runs an op's `.action(...)` and turns everything a user can fix into a message:
 * validation issues per field, engine errors (dates taken, bad input), access errors.
 * Anything unexpected is logged with a short reference and shown as a plain message, so a
 * failed save never takes the whole screen down.
 */
export async function runForm<T>(call: () => Promise<ActionResult<T>>, okMessage = "Saved.", after?: (data: T) => void | Promise<void>): Promise<FormState> {
  try {
    const r = await call();
    if (!r.ok) return { error: r.error };
    await after?.(r.data);
    return { ok: true, message: okMessage };
  } catch (err) {
    unstable_rethrow(err); // let redirect()/notFound() through
    if (err instanceof ZodError) {
      const fieldErrors: Record<string, string> = {};
      for (const i of err.issues) {
        const key = i.path.length ? String(i.path[0]) : "_";
        fieldErrors[key] ??= i.message;
      }
      return { error: fieldErrors._ ?? "Please fix the highlighted fields.", fieldErrors };
    }
    if (err instanceof Unavailable) {
      const who = err.conflicts.map((c) => `${c.unitName}${c.bookingCode ? ` (${c.bookingCode})` : c.source ? ` (${c.source})` : ""}`);
      return { error: who.length ? `${err.message} Taken: ${[...new Set(who)].join(", ")}.` : err.message };
    }
    if (err instanceof InvalidRequest) return { error: err.message };
    const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
    console.error(`[form] unexpected error ref=${ref}`, err);
    return { error: `That didn't save because of a problem on our side. Please try again. If it keeps happening, tell the manager (reference ${ref}).` };
  }
}

/** Plain string fields from a FormData (empty strings kept; the schema decides). */
export function fields<K extends string>(form: FormData, ...names: K[]): Record<K, string> {
  return Object.fromEntries(names.map((n) => [n, String(form.get(n) ?? "")])) as Record<K, string>;
}

/** Checkbox → boolean (an unchecked box is simply absent from the form). */
export const checked = (form: FormData, name: string) => form.get(name) === "on";
