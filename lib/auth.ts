import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { one, pool } from "./db";
export type User = { id: number; name: string; email: string; role: "owner" | "manager" };
const COOKIE = "ff_session", sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const hashPassword = (p: string) => { const s = randomBytes(16).toString("hex"); return `${s}:${scryptSync(p, s, 64).toString("hex")}`; };
export const checkPassword = (p: string, h: string) => { const [s, k] = h.split(":"); return timingSafeEqual(scryptSync(p, s, 64), Buffer.from(k, "hex")); };
export async function tooMany(key: string, limit: number, minutes: number) {
  await pool().query("delete from attempts where at < now() - interval '1 day'");
  await pool().query("insert into attempts(key) values($1)", [key]);
  return (await one("select count(*) n from attempts where key=$1 and at > now() - make_interval(mins => $2)", [key, minutes])).n > limit;
}
export async function startSession(userId: number) {
  const token = randomBytes(32).toString("base64url");
  await pool().query("insert into sessions values($1,$2, now() + interval '14 days')", [sha(token), userId]);
  await pool().query("delete from sessions where expires_at < now()");
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production" && !process.env.ALLOW_HTTP, sameSite: "lax", path: "/", maxAge: 14 * 86400 });
}
export async function endSession() { const c = await cookies(), t = c.get(COOKIE)?.value; if (t) await pool().query("delete from sessions where token_hash=$1", [sha(t)]); c.delete(COOKIE); }
export async function currentUser(): Promise<User | null> {
  const t = (await cookies()).get(COOKIE)?.value; if (!t) return null;
  return (await one<User>("select u.id,u.name,u.email,u.role from sessions s join users u on u.id=s.user_id where s.token_hash=$1 and s.expires_at > now() and u.active", [sha(t)])) ?? null;
}
/** Every dashboard page and action starts here. */
export async function requireUser(role?: "owner"): Promise<User> {
  const u = await currentUser(); if (!u) redirect("/admin/login");
  if (role === "owner" && u.role !== "owner") redirect("/admin?denied=1");
  return u;
}
export const audit = (u: User, what: string) => pool().query("insert into audit(who,what) values($1,$2)", [u.name, what]);
