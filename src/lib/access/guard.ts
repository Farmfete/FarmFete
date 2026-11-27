import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { systemPrisma } from "@/lib/db/client";
import { isPermissionDenied, runAs, type Db } from "@/lib/db/scoped";
import { getSessionUserId } from "@/lib/auth/session";
import { ANON, loadActor, type Actor } from "./actor";
import { authorize, type GuardOptions } from "./authorize";
import { AccessDenied, NotFound, NotSignedIn } from "./errors";

export type GuardContext<A extends Actor = Actor> = { actor: A; db: Db };

/** The current request's actor (deduplicated per request). */
export const currentActor = cache(async (): Promise<Actor> => {
  // Identity is per-request: opt out of prerendering before reading cookies or the clock
  // (session expiry checks call Date.now()). See Next docs: migrating-to-cache-components.
  await connection();
  const userId = await getSessionUserId();
  if (!userId) return ANON;
  return loadActor(systemPrisma(), userId);
});

/**
 * THE guard. Every page, server action and route handler goes through this (or one of
 * the wrappers below). It (1) resolves the actor, (2) checks permissions in TypeScript,
 * (3) runs `fn` in a transaction as the actor's least-privilege Postgres role, so RLS and
 * column grants enforce the same rules again in the database.
 */
export async function guard<T>(opts: GuardOptions, fn: (ctx: GuardContext) => Promise<T>): Promise<T> {
  return guardAs(await currentActor(), opts, fn);
}

/** Same as guard() with an explicit actor (tests, background jobs acting for a user). */
export async function guardAs<T>(actor: Actor, opts: GuardOptions, fn: (ctx: GuardContext) => Promise<T>): Promise<T> {
  authorize(actor, opts);
  try {
    return await runAs({ userId: actor.userId, dbRole: actor.dbRole }, (db) => fn({ actor, db }));
  } catch (err) {
    if (isPermissionDenied(err)) throw new AccessDenied();
    throw err;
  }
}

// ── wrappers ──────────────────────────────────────────────────────────────

const LOGIN_FOR = { staff: "/login", guest: "/guest/login", anon: "/" } as const;

/** For Server Components. Redirects to the right login, or to /denied. */
export async function guardPage<T>(opts: GuardOptions, fn: (ctx: GuardContext) => Promise<T>): Promise<T> {
  try {
    return await guard(opts, fn);
  } catch (err) {
    if (err instanceof NotSignedIn) redirect(LOGIN_FOR[(opts.audience ?? ["staff"])[0]]);
    if (err instanceof AccessDenied) redirect("/denied");
    if (err instanceof NotFound) notFound();
    throw err;
  }
}

/**
 * Public data: always runs as the anonymous database role, whoever is signed in, so a
 * public page can never show more than a stranger would see.
 */
export async function publicData<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  return runAs({ userId: null, dbRole: "ff_anon" }, fn);
}

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string; code: string };

/** For Server Actions. Never throws access errors to the client; returns a result. */
export async function guardAction<T>(opts: GuardOptions, fn: (ctx: GuardContext) => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await guard(opts, fn) };
  } catch (err) {
    if (err instanceof NotSignedIn || err instanceof AccessDenied || err instanceof NotFound) {
      return { ok: false, error: err.message, code: err.code };
    }
    throw err;
  }
}

/** For Route Handlers. Maps access errors to 401/403/404 JSON. */
export async function guardRoute(opts: GuardOptions, fn: (ctx: GuardContext) => Promise<Response>): Promise<Response> {
  try {
    return await guard(opts, fn);
  } catch (err) {
    if (err instanceof NotSignedIn) return Response.json({ error: err.message }, { status: 401 });
    if (err instanceof AccessDenied) return Response.json({ error: err.message }, { status: 403 });
    if (err instanceof NotFound) return Response.json({ error: err.message }, { status: 404 });
    throw err;
  }
}

export { AccessDenied, NotFound, NotSignedIn };
