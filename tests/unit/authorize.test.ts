import { describe, expect, it } from "vitest";
import { ANON, type GuestActor, type StaffActor } from "@/lib/access/actor";
import { authorize } from "@/lib/access/authorize";
import { DB_ROLE, permissionsFor, ROLE_PERMISSIONS } from "@/lib/access/catalogue";
import { AccessDenied, NotSignedIn } from "@/lib/access/errors";

const kitchen: StaffActor = {
  kind: "staff", userId: "u", name: "Chef", membershipId: "m", organizationId: "o", roleKey: "kitchen",
  baseRole: "KITCHEN", dbRole: DB_ROLE.KITCHEN, permissions: permissionsFor("KITCHEN", ROLE_PERMISSIONS.KITCHEN), propertyIds: ["p1"],
};
const guest: GuestActor = { kind: "guest", userId: "g", organizationId: "o", contactIds: ["c"], dbRole: "ff_guest" };

describe("authorize (deny by default)", () => {
  it("anonymous callers must sign in", () => {
    expect(() => authorize(ANON, { perm: "booking.read" })).toThrow(NotSignedIn);
  });
  it("staff need the permission", () => {
    expect(() => authorize(kitchen, { perm: "kitchen.read" })).not.toThrow();
    expect(() => authorize(kitchen, { perm: "folio.read" })).toThrow(AccessDenied);
    expect(() => authorize(kitchen, { perm: "books.read" })).toThrow(AccessDenied);
  });
  it("any-of and all-of", () => {
    expect(() => authorize(kitchen, { perm: ["books.read", "kitchen.read"] })).not.toThrow();
    expect(() => authorize(kitchen, { perm: ["books.read", "kitchen.read"], all: true })).toThrow(AccessDenied);
  });
  it("property assignment is enforced", () => {
    expect(() => authorize(kitchen, { perm: "kitchen.read", propertyId: "p1" })).not.toThrow();
    expect(() => authorize(kitchen, { perm: "kitchen.read", propertyId: "p2" })).toThrow(AccessDenied);
  });
  it("guests only reach guest-audience operations and never staff permissions", () => {
    expect(() => authorize(guest, {})).toThrow(AccessDenied);
    expect(() => authorize(guest, { audience: ["guest"] })).not.toThrow();
    expect(() => authorize(guest, { audience: ["guest"], perm: "booking.read" })).toThrow(AccessDenied);
  });
  it("custom roles can't exceed their base role's ceiling", () => {
    const perms = permissionsFor("KITCHEN", [...ROLE_PERMISSIONS.KITCHEN, "books.read", "folio.read"]);
    expect(perms.has("books.read")).toBe(false);
    expect(perms.has("folio.read")).toBe(false);
  });
});
