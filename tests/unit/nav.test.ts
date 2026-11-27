import { describe, expect, it } from "vitest";
import type { StaffActor } from "@/lib/access/actor";
import { DB_ROLE, permissionsFor, ROLE_PERMISSIONS, type BaseRoleKey } from "@/lib/access/catalogue";
import { adminNavFor, homeFor, managerNavFor, STAFF_TABS, staffTabsFor } from "@/lib/access/nav";

function staff(baseRole: Exclude<BaseRoleKey, "CUSTOM">): StaffActor {
  return {
    kind: "staff", userId: "u", name: "n", membershipId: "m", organizationId: "o", roleKey: baseRole,
    baseRole, dbRole: DB_ROLE[baseRole], permissions: permissionsFor(baseRole, ROLE_PERMISSIONS[baseRole]), propertyIds: [],
  };
}

const hrefs = (items: { href: string }[]) => items.map((i) => i.href);

describe("bottom nav per role", () => {
  it("caretaker sees only caretaker tabs", () => {
    expect(hrefs(staffTabsFor(staff("HOUSEKEEPING")))).toEqual(["/staff/caretaker", "/staff/rooms", "/staff/tasks", "/staff/cash", "/staff/me"]);
  });
  it("kitchen sees only kitchen tabs", () => {
    expect(hrefs(staffTabsFor(staff("KITCHEN")))).toEqual(["/staff/kitchen", "/staff/kitchen/prep", "/staff/kitchen/purchases", "/staff/sop", "/staff/me"]);
  });
  it("manager sees only manager tabs", () => {
    expect(hrefs(staffTabsFor(staff("MANAGER")))).toEqual(["/staff/today", "/staff/bookings", "/staff/enquiries", "/staff/approvals", "/staff/me"]);
  });
  it("owner gets the admin sidebar, not staff tabs", () => {
    const owner = staff("OWNER_ADMIN");
    expect(staffTabsFor(owner)).toEqual([]);
    expect(hrefs(adminNavFor(owner))).toContain("/manager/accounts");
    expect(homeFor(owner)).toBe("/admin");
  });
  it("non-owners get no admin sidebar", () => {
    for (const r of ["MANAGER", "HOUSEKEEPING", "KITCHEN"] as const) expect(adminNavFor(staff(r))).toEqual([]);
  });

  it("every tab a role is given is guarded by a permission that role holds", () => {
    for (const [role, tabs] of Object.entries(STAFF_TABS)) {
      const perms = new Set(ROLE_PERMISSIONS[role as keyof typeof ROLE_PERMISSIONS]);
      for (const t of tabs) expect(perms.has(t.perm), `${role} -> ${t.href}`).toBe(true);
    }
  });

  it("no role can open another role's exclusive tab", () => {
    const kitchen = staff("KITCHEN").permissions;
    const caretaker = staff("HOUSEKEEPING").permissions;
    // guests, money and the cash box are the caretaker's; meals and prep are the kitchen's
    for (const href of ["/staff/caretaker", "/staff/cash"]) expect(kitchen.has(STAFF_TABS.HOUSEKEEPING.find((t) => t.href === href)!.perm), `kitchen must not open ${href}`).toBe(false);
    for (const href of ["/staff/kitchen", "/staff/kitchen/prep"]) expect(caretaker.has(STAFF_TABS.KITCHEN.find((t) => t.href === href)!.perm), `caretaker must not open ${href}`).toBe(false);
  });

  it("the back-office (/manager) is for the manager and the owner, not caretaker or kitchen", () => {
    expect(hrefs(managerNavFor(staff("MANAGER")))).toEqual(["/manager/bookings", "/manager/bookings/new", "/manager/queries", "/manager/clients", "/manager/reviews", "/manager/accounts", "/manager/requests", "/manager/payments", "/manager/tasks", "/manager/alerts"]);
    expect(hrefs(managerNavFor(staff("OWNER_ADMIN")))).toContain("/manager/payments");
    expect(hrefs(adminNavFor(staff("OWNER_ADMIN")))).toContain("/manager/bookings");
    expect(managerNavFor(staff("HOUSEKEEPING"))).toEqual([]);
    expect(managerNavFor(staff("KITCHEN"))).toEqual([]);
    expect(homeFor(staff("MANAGER"))).toBe("/manager/bookings");
  });

  it("an edited role that loses a permission loses the tab", () => {
    const narrowed: StaffActor = { ...staff("HOUSEKEEPING"), permissions: permissionsFor("HOUSEKEEPING", ["booking.checkin", "people.self"]) };
    expect(hrefs(staffTabsFor(narrowed))).toEqual(["/staff/caretaker", "/staff/rooms", "/staff/me"]);
  });
});
