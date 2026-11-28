import type { Actor, StaffActor } from "./actor";
import type { Permission } from "./catalogue";

export type IconName =
  | "sun" | "bed" | "check-square" | "wallet" | "user" | "utensils" | "clipboard-list" | "package"
  | "calendar" | "message-square" | "badge-check" | "layout-dashboard" | "users" | "book-open"
  | "scroll-text" | "building" | "calendar-days" | "house" | "sparkles" | "tag" | "globe" | "bell" | "mail" | "plus" | "receipt" | "help" | "shopping" | "chef" | "inbox" | "contact" | "star";

export type NavItem = {
  href: string;
  label: string;
  labelHi: string;
  icon: IconName;
  /** The page at `href` is guarded by exactly this permission. */
  perm: Permission;
};

const tab = (href: string, label: string, labelHi: string, icon: IconName, perm: Permission): NavItem => ({
  href, label, labelHi, icon, perm,
});

export const TABS = {
  today: tab("/staff/today", "Today", "आज", "sun", "booking.checkin"),
  rooms: tab("/staff/rooms", "Rooms", "कमरे", "bed", "booking.checkin"),
  tasks: tab("/staff/tasks", "Tasks", "काम", "check-square", "task.work"),
  cash: tab("/staff/cash", "Cash", "नकद", "wallet", "cash.own"),
  meals: tab("/staff/meals", "Meals", "भोजन", "utensils", "kitchen.read"),
  orders: tab("/staff/orders", "Orders", "ऑर्डर", "clipboard-list", "kitchen.work"),
  stock: tab("/staff/stock", "Stock", "स्टॉक", "package", "stock.work"),
  bookings: tab("/staff/bookings", "Bookings", "बुकिंग", "calendar", "booking.manage"),
  enquiries: tab("/staff/enquiries", "Enquiries", "पूछताछ", "message-square", "crm.read"),
  approvals: tab("/staff/approvals", "Approvals", "मंज़ूरी", "badge-check", "expense.approve"),
  me: tab("/staff/me", "Me", "मैं", "user", "people.self"),
  caretaker: tab("/staff/caretaker", "Guests", "मेहमान", "users", "booking.checkin"),
  kitchen: tab("/staff/kitchen", "Meals", "खाना", "chef", "kitchen.read"),
  prep: tab("/staff/kitchen/prep", "Prep", "तैयारी", "clipboard-list", "kitchen.read"),
  buy: tab("/staff/kitchen/purchases", "Buy", "ख़रीद", "shopping", "expense.submit"),
  help: tab("/staff/sop", "Help", "मदद", "help", "people.self"),
} as const;

/** Bottom-nav tabs per staff role (max 5, thumb-reachable). */
export const STAFF_TABS: Record<"HOUSEKEEPING" | "KITCHEN" | "MANAGER", NavItem[]> = {
  HOUSEKEEPING: [TABS.caretaker, TABS.rooms, TABS.tasks, TABS.cash, TABS.me], // Help is under Me
  KITCHEN: [TABS.kitchen, TABS.prep, TABS.buy, TABS.help, TABS.me],
  MANAGER: [TABS.today, TABS.bookings, TABS.enquiries, TABS.approvals, TABS.me],
};

export const ADMIN_NAV: NavItem[] = [
  tab("/admin", "Dashboard", "डैशबोर्ड", "layout-dashboard", "books.read"),
  tab("/admin/reports", "Reports", "रिपोर्ट", "scroll-text", "books.read"),
  tab("/staff/approvals", "Approvals", "मंज़ूरी", "badge-check", "expense.approve"),
  tab("/manager/tasks", "Tasks", "काम", "check-square", "task.read"),
  tab("/admin/calendar", "Calendar", "कैलेंडर", "calendar-days", "inventory.read"),
  tab("/manager/bookings", "Back office", "बैक ऑफ़िस", "receipt", "booking.read"),
  tab("/admin/bookings", "Next 30 days", "अगले 30 दिन", "calendar", "booking.read"),
  tab("/manager/reviews", "Reviews", "समीक्षाएँ", "star", "review.read"),
  tab("/admin/requests", "Guest requests", "अनुरोध", "message-square", "booking.manage"),
  tab("/admin/pricing", "Pricing", "दरें", "tag", "pricing.read"),
  tab("/admin/units", "Units", "यूनिट", "house", "property.manage"),
  tab("/admin/addons", "Add-ons", "ऐड-ऑन", "sparkles", "property.manage"),
  tab("/admin/property", "Property", "प्रॉपर्टी", "building", "property.manage"),
  tab("/admin/content", "Website", "वेबसाइट", "globe", "content.manage"),
  tab("/admin/notifications", "Messages", "संदेश", "mail", "notification.manage"),
  tab("/admin/sops", "SOPs", "SOP", "help", "property.manage"),
  tab("/admin/alerts", "My alerts", "अलर्ट", "bell", "people.self"),
  tab("/admin/staff", "Staff", "स्टाफ़", "users", "staff.read"),
  tab("/manager/accounts", "Accounts", "खाते", "book-open", "books.read"),
  tab("/admin/audit", "Audit log", "ऑडिट", "scroll-text", "audit.read"),
  tab("/admin/privacy", "Privacy requests", "गोपनीयता", "users", "org.manage"),
  tab("/admin/import", "Import data", "आयात", "inbox", "import.manage"),
];

/** The bookings back-office (/manager): managers, and the Owner. */
export const MANAGER_NAV: NavItem[] = [
  tab("/manager/bookings", "Bookings", "बुकिंग", "calendar", "booking.read"),
  tab("/manager/bookings/new", "New booking", "नई बुकिंग", "plus", "booking.manage"),
  tab("/manager/queries", "Queries", "पूछताछ", "inbox", "crm.read"),
  tab("/manager/clients", "Clients", "ग्राहक", "contact", "crm.read"),
  tab("/manager/reviews", "Reviews", "समीक्षाएँ", "star", "review.read"),
  tab("/manager/accounts", "Accounts", "खाते", "book-open", "books.statements"),
  tab("/manager/requests", "Guest requests", "अनुरोध", "message-square", "booking.manage"),
  tab("/manager/payments", "Payments to verify", "भुगतान जाँच", "badge-check", "payment.verify"),
  tab("/manager/tasks", "Task board", "काम", "check-square", "task.read"),
  tab("/manager/alerts", "My alerts", "अलर्ट", "bell", "people.self"),
];

export function managerNavFor(actor: StaffActor): NavItem[] {
  if (actor.baseRole === "HOUSEKEEPING" || actor.baseRole === "KITCHEN") return [];
  return MANAGER_NAV.filter((t) => actor.permissions.has(t.perm));
}

/** Tabs a staff member sees: their role's set, minus anything their permissions lack. */
export function staffTabsFor(actor: StaffActor): NavItem[] {
  if (actor.baseRole === "OWNER_ADMIN") return [];
  const base = actor.baseRole === "CUSTOM" ? STAFF_TABS.MANAGER : STAFF_TABS[actor.baseRole];
  return base.filter((t) => actor.permissions.has(t.perm));
}

export function adminNavFor(actor: StaffActor): NavItem[] {
  if (actor.baseRole !== "OWNER_ADMIN") return [];
  return ADMIN_NAV.filter((t) => actor.permissions.has(t.perm));
}

/** Where a signed-in actor lands after login. */
export function homeFor(actor: Actor): string {
  if (actor.kind === "guest") return "/guest";
  if (actor.kind === "anon") return "/";
  if (actor.baseRole === "OWNER_ADMIN") return "/admin";
  if (actor.baseRole === "MANAGER" && actor.permissions.has("booking.read")) return "/manager/bookings";
  return staffTabsFor(actor)[0]?.href ?? "/staff/me";
}
