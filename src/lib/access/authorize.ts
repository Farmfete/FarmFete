import type { Actor } from "./actor";
import type { Permission } from "./catalogue";
import { AccessDenied, NotSignedIn } from "./errors";

export type Audience = "staff" | "guest" | "anon";

export type GuardOptions = {
  /** Who may call this. Defaults to ["staff"]. */
  audience?: Audience[];
  /** Staff permission(s) required. With several, ANY one suffices unless `all: true`. */
  perm?: Permission | Permission[];
  all?: boolean;
  /** Property the operation targets; staff must be assigned to it. */
  propertyId?: string | null;
};

/** Pure, deny-by-default authorization decision. Throws on refusal. */
export function authorize(actor: Actor, opts: GuardOptions = {}): void {
  const audience = opts.audience ?? ["staff"];
  if (!audience.includes(actor.kind)) {
    if (actor.kind === "anon") throw new NotSignedIn();
    throw new AccessDenied();
  }
  if (actor.kind !== "staff") {
    if (opts.perm) throw new AccessDenied(); // permissions are staff-only
    return;
  }
  if (opts.perm) {
    const perms = Array.isArray(opts.perm) ? opts.perm : [opts.perm];
    const ok = opts.all ? perms.every((p) => actor.permissions.has(p)) : perms.some((p) => actor.permissions.has(p));
    if (!ok) throw new AccessDenied();
  }
  if (opts.propertyId && actor.propertyIds !== "all" && !actor.propertyIds.includes(opts.propertyId)) {
    throw new AccessDenied();
  }
}

export function can(actor: Actor, perm: Permission): boolean {
  return actor.kind === "staff" && actor.permissions.has(perm);
}
