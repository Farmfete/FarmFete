/**
 * THE access-control source of truth.
 *
 * - The server guard (`guard.ts`) checks these permission strings.
 * - `tools/gen-rls.ts` turns the same data into Postgres GRANTs and RLS policies
 *   (prisma/sql/060_rls.generated.sql), so the database enforces what the app enforces.
 *
 * Pure data: no server-only imports, so build tools can load it.
 */

export const PERMISSIONS = [
  "org.manage",
  "property.read",
  "property.manage", // property settings, units, add-ons, channel feeds (Owner)
  "content.manage",
  "media.private",
  "inventory.read",
  "inventory.claim",
  "inventory.manage",
  "pricing.read",
  "pricing.manage",
  "booking.read",
  "booking.manage",
  "booking.checkin",
  "guestid.read",
  "folio.read",
  "folio.manage",
  "payment.read",
  "payment.record",
  "payment.verify",
  "invoice.read",
  "invoice.manage",
  "crm.read",
  "crm.manage",
  "crm.arrivals",
  "review.read",
  "review.manage",
  "review.publish",
  "task.read",
  "task.work",
  "task.manage",
  "maintenance.read",
  "maintenance.report",
  "maintenance.manage",
  "kitchen.read",
  "kitchen.work",
  "kitchen.order",
  "kitchen.manage",
  "stock.read",
  "stock.work",
  "stock.manage",
  "expense.submit",
  "expense.read",
  "expense.approve",
  "cash.own",
  "cash.handover.ack",
  "books.read",
  "books.manage",
  "books.statements", // balances and statements of money accounts (cash, bank, advances, deposits), cash closing
  "payroll.read",
  "payroll.manage",
  "people.self",
  "people.review",
  "staff.read",
  "staff.invite",
  "staff.manage",
  "notification.manage",
  "audit.read",
  "import.manage",
  "export.manage",
  "decision.manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const BASE_ROLES = ["OWNER_ADMIN", "MANAGER", "HOUSEKEEPING", "KITCHEN", "CUSTOM"] as const;
export type BaseRoleKey = (typeof BASE_ROLES)[number];

/** Postgres role each base role runs as. Custom roles run as ff_custom (manager-level ceiling). */
export const DB_ROLE: Record<BaseRoleKey | "GUEST" | "ANON", string> = {
  OWNER_ADMIN: "ff_owner",
  MANAGER: "ff_manager",
  HOUSEKEEPING: "ff_caretaker",
  KITCHEN: "ff_kitchen",
  CUSTOM: "ff_custom",
  GUEST: "ff_guest",
  ANON: "ff_anon",
};

const MANAGER_PERMS: Permission[] = [
  "property.read", "media.private",
  "inventory.read", "inventory.claim", "inventory.manage",
  "pricing.read",
  "booking.read", "booking.manage", "booking.checkin", "guestid.read",
  "folio.read", "folio.manage",
  "payment.read", "payment.record", "payment.verify",
  "invoice.read", "invoice.manage",
  "crm.read", "crm.manage", "crm.arrivals",
  "review.read", "review.manage",
  "task.read", "task.work", "task.manage",
  "maintenance.read", "maintenance.report", "maintenance.manage",
  "kitchen.read", "kitchen.work", "kitchen.order", "kitchen.manage",
  "stock.read", "stock.work", "stock.manage",
  "expense.submit", "expense.read", "expense.approve",
  "cash.own", "cash.handover.ack", "books.statements",
  "people.self", "people.review",
  "staff.read",
];

/**
 * Default permission sets for the system roles (seeded into Role.permissions).
 * OWNER_ADMIN implicitly holds every permission (mirrored in SQL by app.has_perm).
 */
export const ROLE_PERMISSIONS: Record<Exclude<BaseRoleKey, "CUSTOM">, readonly Permission[]> = {
  OWNER_ADMIN: PERMISSIONS,
  MANAGER: MANAGER_PERMS,
  HOUSEKEEPING: [
    "property.read", "media.private",
    "inventory.read",
    "booking.read", "booking.checkin", "guestid.read",
    "folio.read", // amount to collect at checkout
    "payment.record", // enter cash/UPI; someone else verifies
    "crm.arrivals", // name + phone of arriving / in-house guests only
    "task.read", "task.work",
    "maintenance.read", "maintenance.report",
    "kitchen.order",
    "stock.read",
    "expense.submit",
    "cash.own",
    "people.self",
  ],
  KITCHEN: [
    "property.read",
    "inventory.read",
    "booking.read", // meal board needs stays; no amounts exist on Booking
    "task.read", "task.work",
    "maintenance.report",
    "kitchen.read", "kitchen.work",
    "stock.read", "stock.work",
    "expense.submit",
    "people.self",
  ],
};

/**
 * Database ceiling per base role: a custom role may narrow but never exceed it.
 * Kitchen additionally cannot SELECT any money column (see MONEY_COLUMN).
 */
export const DB_ROLE_CEILING: Record<string, readonly Permission[]> = {
  ff_owner: PERMISSIONS,
  ff_manager: MANAGER_PERMS,
  ff_custom: MANAGER_PERMS,
  ff_caretaker: ROLE_PERMISSIONS.HOUSEKEEPING,
  ff_kitchen: ROLE_PERMISSIONS.KITCHEN,
};

/** Roles that may never read amounts. Enforced with column-level GRANTs. */
export const NO_MONEY_DB_ROLES = ["ff_kitchen"] as const;
/** A column holds money iff its name ends with Paise (or PaiseMilli). */
export const MONEY_COLUMN = /Paise(Milli)?$/;

// ─────────────────────────── table policies ───────────────────────────

/** SQL predicate fragments. `$org` / `$prop` are replaced with the row's columns. */
type Pred = string;

export type TablePolicy = {
  /** Staff permission(s) that allow SELECT (any one suffices). */
  read: Permission[];
  /** Staff permission(s) that allow INSERT/UPDATE/DELETE (any one suffices). */
  write: Permission[];
  /** Extra staff read path: permission + row predicate (e.g. own expenses). */
  readOwn?: { perm: Permission; where: Pred };
  /** Guest (ff_guest) read predicate. Guests never write in the foundation. */
  guest?: Pred;
  /** Public (ff_anon) read predicate. */
  anon?: Pred;
  /** Any active member may INSERT (audit log, outbox, idempotency keys). */
  insertAnyMember?: boolean;
  /** No UPDATE/DELETE for anyone (append-only). */
  appendOnly?: boolean;
  /** Platform/system table: no grants to any app role. */
  systemOnly?: boolean;
};

const me = `app.membership_id("organizationId")`;
const guestBooking = `"bookingId" IN (SELECT app.guest_booking_ids())`;
const guestContact = `"contactId" IN (SELECT app.guest_contact_ids())`;

const T = (read: Permission[], write: Permission[], extra: Partial<TablePolicy> = {}): TablePolicy => ({
  read,
  write,
  ...extra,
});

export const TABLE_POLICIES: Record<string, TablePolicy> = {
  // platform (RLS-enabled, handled specially in gen-rls)
  Organization: T(["property.read"], ["org.manage"]),
  User: T(["staff.read"], ["staff.invite"]),
  WebhookEvent: T([], [], { systemOnly: true }),
  RateLimitBucket: T([], [], { systemOnly: true }),

  // tenancy & admin
  LegalEntity: T(["property.read"], ["property.manage"]),
  Property: T(["property.read"], ["property.manage"], { anon: `"isActive"`, guest: `"isActive"` }),
  PropertyEntityPeriod: T(["books.read"], ["org.manage"]),
  Role: T(["staff.read"], ["staff.manage"], { readOwn: { perm: "people.self", where: `"id" = app.my_role_id("organizationId")` } }),
  Membership: T(["staff.read"], ["staff.invite", "staff.manage"], { readOwn: { perm: "people.self", where: `"userId" = app.uid()` } }),
  MembershipProperty: T(["staff.read"], ["staff.manage"], { readOwn: { perm: "people.self", where: `"membershipId" = ${me}` } }),
  AuditLog: T(["audit.read"], [], { insertAnyMember: true, appendOnly: true }),
  SupportAccessGrant: T(["org.manage"], ["org.manage"]),
  DecisionRecord: T(["decision.manage"], ["decision.manage"]),
  NumberSequence: T(["booking.manage", "invoice.manage"], ["booking.manage", "invoice.manage"]),
  IdempotencyKey: T([], [], { insertAnyMember: true, readOwn: { perm: "people.self", where: `"membershipId" = ${me}` } }),

  // content
  Page: T(["property.read"], ["content.manage"], { anon: `"status" = 'PUBLISHED'` }),
  MediaAsset: T(["media.private"], ["content.manage", "task.work", "booking.checkin", "expense.submit"], {
    readOwn: { perm: "property.read", where: `(NOT "isPrivate" OR "uploadedByMembershipId" = ${me})` },
    anon: `NOT "isPrivate" AND "deletedAt" IS NULL`,
  }),
  Amenity: T(["property.read"], ["property.manage"], { anon: "true" }),
  UnitAmenity: T(["property.read"], ["property.manage"], { anon: "true" }),
  Faq: T(["property.read"], ["content.manage"], { anon: `"isPublished"` }),
  ContentItem: T(["property.read"], ["content.manage"], { anon: `"isPublished"` }),
  RoomReport: T(["booking.checkin", "task.read", "maintenance.read"], ["booking.checkin", "maintenance.manage"]),
  PageSection: T(["property.read"], ["content.manage"], { anon: `"isPublished"` }),
  SiteSettings: T(["property.read"], ["content.manage"], { anon: "true" }),
  Policy: T(["property.read"], ["property.manage"], { anon: `"status" = 'APPROVED'` }),

  // inventory
  // Owner edits units; inventory staff may only change housekeeping readiness (trigger app.fn_unit_owner_fields).
  Unit: T(["inventory.read"], ["property.manage", "inventory.manage"], { anon: `"isActive"`, guest: `"isActive"` }),
  ResourceClaim: T(["inventory.read"], ["inventory.claim"]),
  InventoryBlock: T(["inventory.read"], ["inventory.manage"]),
  ChannelConnector: T(["property.manage"], ["property.manage"]),
  ChannelReservation: T(["inventory.read"], ["property.manage"]),

  // pricing
  MealPlanDef: T(["pricing.read"], ["pricing.manage"], { guest: `"isActive"` }),
  AgeBand: T(["pricing.read"], ["pricing.manage"]),
  RatePlan: T(["pricing.read"], ["pricing.manage"]),
  UnitRate: T(["pricing.read"], ["pricing.manage"]),
  RateOverride: T(["pricing.read"], ["pricing.manage"]),
  Season: T(["pricing.read"], ["pricing.manage"]),
  StayRule: T(["pricing.read"], ["pricing.manage"]),
  PricingRule: T(["pricing.read"], ["pricing.manage"]),
  TaxProfile: T(["pricing.read"], ["books.manage"]),
  TaxRule: T(["pricing.read"], ["books.manage"]),
  AddOn: T(["pricing.read"], ["property.manage"], { anon: `"isActive" AND "sellOnline"` }),
  Coupon: T(["pricing.read"], ["pricing.manage"]),
  CouponRedemption: T(["folio.read"], ["booking.manage"]),
  Quote: T(["folio.read"], ["booking.manage"]),
  QuoteLine: T(["folio.read"], ["booking.manage"]),

  // CRM
  Contact: T(["crm.read"], ["crm.manage"], {
    readOwn: { perm: "crm.arrivals", where: `"id" IN (SELECT app.arrival_contact_ids("organizationId"))` },
    guest: `"authUserId" = app.uid()`,
  }),
  ContactConsent: T(["crm.read"], ["crm.manage"]),
  ContactNote: T(["crm.read"], ["crm.manage"]),
  Enquiry: T(["crm.read"], ["crm.manage"]),
  EnquiryDate: T(["crm.read"], ["crm.manage"]),
  Message: T(["crm.read"], ["crm.manage"], { guest: guestContact }),
  ImportBatch: T(["import.manage"], ["import.manage"]),
  ImportRow: T(["import.manage"], ["import.manage"]),
  DataRequest: T(["crm.manage"], ["crm.manage"]),

  // bookings
  Booking: T(["booking.read"], ["booking.manage", "booking.checkin"], { guest: guestContact }),
  BookingUnit: T(["booking.read"], ["booking.manage"], { guest: guestBooking }),
  BookingChangeRequest: T(["booking.read"], ["booking.manage"], { guest: guestBooking }),
  BookingGuest: T(["booking.read"], ["booking.manage", "booking.checkin"], { guest: guestBooking }),
  GuestIdDocument: T(["guestid.read"], ["booking.checkin"], {
    guest: `"bookingGuestId" IN (SELECT bg."id" FROM "BookingGuest" bg WHERE bg."bookingId" IN (SELECT app.guest_booking_ids()))`,
  }),
  ForeignGuestReport: T(["booking.checkin"], ["booking.checkin"]),
  BookingStatusHistory: T(["booking.read"], ["booking.manage", "booking.checkin"], { appendOnly: true }),
  Folio: T(["folio.read"], ["folio.manage"], { guest: guestBooking }),
  FolioLine: T(["folio.read"], ["folio.manage", "kitchen.work"], { guest: `"folioId" IN (SELECT app.guest_folio_ids())` }),
  ServiceRequest: T(["booking.read"], ["booking.manage", "booking.checkin"]),
  Incident: T(["maintenance.read", "booking.manage"], ["maintenance.report", "booking.checkin", "maintenance.manage"], {
    readOwn: { perm: "maintenance.report", where: `"reportedByMembershipId" = ${me}` },
  }),
  Sop: T(["people.self"], ["property.manage"]),

  // payments & invoices
  PaymentProviderAccount: T(["payment.verify", "books.manage"], ["books.manage"]), // no secrets here: credentialsRef names an env var
  PaymentIntent: T(["payment.read"], ["payment.record"], { guest: guestBooking }),
  Receipt: T(["payment.read"], ["payment.record", "payment.verify"], {
    readOwn: { perm: "payment.record", where: `"enteredByMembershipId" = ${me}` },
    guest: guestContact,
  }),
  ReceiptAllocation: T(["payment.read"], ["payment.record", "payment.verify"], { guest: guestBooking }),
  Refund: T(["payment.read"], ["payment.verify"], { guest: guestBooking }),
  Settlement: T(["books.read"], ["books.manage"]),
  SettlementLine: T(["books.read"], ["books.manage"]),
  Invoice: T(["invoice.read"], ["invoice.manage"], { guest: guestBooking }),
  InvoiceLine: T(["invoice.read"], ["invoice.manage"], { guest: `"invoiceId" IN (SELECT app.guest_invoice_ids())` }),
  InvoiceReceiptLink: T(["invoice.read"], ["invoice.manage"]),

  // notifications
  NotificationTemplate: T(["notification.manage"], ["notification.manage"]),
  AutomationRule: T(["notification.manage"], ["notification.manage"]),
  Notification: T(["notification.manage"], ["notification.manage"], { insertAnyMember: true, readOwn: { perm: "people.self", where: `"membershipId" = ${me}` } }),
  OutboxEvent: T(["notification.manage"], ["notification.manage"], { insertAnyMember: true }),
  PushSubscription: T(["notification.manage"], ["notification.manage"], { readOwn: { perm: "people.self", where: `"membershipId" = ${me}` } }),
  GuestInfo: T(["booking.read", "notification.manage"], ["notification.manage", "property.manage"]),
  DigestRun: T(["notification.manage"], ["notification.manage"]),

  // tasks
  TaskTemplate: T(["task.read"], ["task.manage"]),
  ChecklistVersion: T(["task.read"], ["task.manage"]),
  Task: T(["task.read"], ["task.work", "task.manage"]),
  TaskEvidence: T(["task.read"], ["task.work", "task.manage"]),

  // maintenance
  Asset: T(["maintenance.read"], ["maintenance.manage"]),
  AmcContract: T(["maintenance.read"], ["maintenance.manage"]),
  MeterReading: T(["maintenance.read"], ["maintenance.report", "maintenance.manage"]),
  WorkOrder: T(["maintenance.read"], ["maintenance.report", "maintenance.manage"], {
    readOwn: { perm: "maintenance.report", where: `"ownerMembershipId" = ${me}` },
  }),

  // stock
  StockItem: T(["stock.read"], ["stock.manage"]),
  UnitConversion: T(["stock.read"], ["stock.manage"]),
  StockLocation: T(["stock.read"], ["stock.manage"]),
  StockLevelRule: T(["stock.read"], ["stock.manage"]),
  StockBatch: T(["stock.read"], ["stock.work", "stock.manage"]),
  StockMovement: T(["stock.read"], ["stock.work", "stock.manage"], { appendOnly: true }),
  StockCount: T(["stock.read"], ["stock.work", "stock.manage"]),
  StockCountLine: T(["stock.read"], ["stock.work", "stock.manage"]),
  PurchaseOrder: T(["stock.read"], ["stock.work", "stock.manage"]),
  PurchaseOrderLine: T(["stock.read"], ["stock.work", "stock.manage"]),
  GoodsReceipt: T(["stock.read"], ["stock.work", "stock.manage"]),
  GoodsReceiptLine: T(["stock.read"], ["stock.work", "stock.manage"]),

  // kitchen
  MenuItem: T(["kitchen.read", "kitchen.order"], ["kitchen.manage"]),
  Recipe: T(["kitchen.read"], ["kitchen.manage"]),
  RecipeLine: T(["kitchen.read"], ["kitchen.manage"]),
  FixedMenu: T(["kitchen.read"], ["kitchen.manage"]),
  MealService: T(["kitchen.read", "booking.read"], ["kitchen.work", "booking.manage"], { guest: guestBooking }),
  KitchenOrder: T(["kitchen.read", "kitchen.order"], ["kitchen.work", "kitchen.order"], { guest: guestBooking }),
  KitchenOrderItem: T(["kitchen.read", "kitchen.order"], ["kitchen.work", "kitchen.order"], {
    guest: `"orderId" IN (SELECT app.guest_kitchen_order_ids())`,
  }),

  // accounts (books are admin-only, A4)
  Vendor: T(["expense.submit"], ["expense.approve", "books.manage"]),
  LedgerAccount: T(["books.read", "books.statements"], ["books.manage"], {
    readOwn: { perm: "cash.own", where: `"custodianMembershipId" = ${me}` },
  }),
  JournalEntry: T(["books.read", "books.statements"], ["books.manage"], { appendOnly: true }),
  // statements: the manager sees money accounts (assets, liabilities), never income or expense lines
  JournalLine: T(["books.read"], ["books.manage"], {
    appendOnly: true,
    readOwn: { perm: "books.statements", where: `"accountId" IN (SELECT la."id" FROM "LedgerAccount" la WHERE la."type" IN ('ASSET', 'LIABILITY'))` },
  }),
  FiscalPeriod: T(["books.read"], ["books.manage"]),
  AllocationRule: T(["books.read"], ["books.manage"]),
  Expense: T(["expense.read"], ["expense.submit", "expense.approve"], {
    readOwn: { perm: "expense.submit", where: `"spentByMembershipId" = ${me}` },
  }),
  ExpenseAllocation: T(["expense.read"], ["expense.approve"]),
  RecurringExpenseTemplate: T(["books.read"], ["books.manage"]),
  RecurringOccurrence: T(["books.read"], ["books.manage"]),
  Disbursement: T(["books.read"], ["books.manage"]),
  CashHandover: T(["books.read"], ["cash.own", "cash.handover.ack"], {
    readOwn: { perm: "cash.own", where: `(${me} IN ("initiatedByMembershipId", "acknowledgedByMembershipId"))` },
  }),
  CashCount: T(["books.read", "books.statements"], ["cash.own", "books.manage"], {
    readOwn: { perm: "cash.own", where: `"countedByMembershipId" = ${me}` },
  }),
  Transfer: T(["books.read", "books.statements"], ["books.manage"]),
  // insights: written by the system (visit beacon, monthly report job); the Owner reads
  SiteVisit: T(["books.read", "crm.read"], []),
  ReportDispatch: T(["books.read"], []),
  BankStatementImport: T(["books.read"], ["books.manage"]),
  BankStatementLine: T(["books.read"], ["books.manage"]),
  ReconciliationMatch: T(["books.read"], ["books.manage"]),

  // people
  StaffProfile: T(["payroll.read"], ["payroll.manage"]),
  Shift: T(["people.review"], ["people.review"], { readOwn: { perm: "people.self", where: `"membershipId" = ${me}` } }),
  OnsiteChallenge: T(["people.self"], ["people.review"]),
  AttendanceEvent: T(["people.review"], ["people.self", "people.review"], {
    readOwn: { perm: "people.self", where: `"membershipId" = ${me}` },
  }),
  StaffRequest: T(["people.review"], ["people.self", "people.review"], {
    readOwn: { perm: "people.self", where: `"membershipId" = ${me}` },
  }),
  PayrollPeriod: T(["payroll.read"], ["payroll.manage"]),
  PayrollLine: T(["payroll.read"], ["payroll.manage"]),

  // reviews
  ReviewInvite: T(["review.read"], ["review.manage"]),
  ReviewNote: T(["review.read"], ["review.manage"]),
  ReviewStaff: T(["review.read"], ["review.manage"]),
  Review: T(["review.read"], ["review.manage", "review.publish"], {
    anon: `"publishState" = 'PUBLISHED'`,
    guest: `("publishState" = 'PUBLISHED' OR ${guestBooking})`,
  }),

  // exports
  ExportTarget: T(["export.manage"], ["export.manage"]),
  ExportRun: T(["export.manage"], ["export.manage"]),
  ExportRecord: T(["export.manage"], ["export.manage"]),
};

// ─────────────────────────── helpers ───────────────────────────

export function permissionsFor(baseRole: BaseRoleKey, rolePermissions: readonly string[]): Set<Permission> {
  if (baseRole === "OWNER_ADMIN") return new Set(PERMISSIONS);
  const ceiling = new Set(DB_ROLE_CEILING[DB_ROLE[baseRole]] ?? []);
  // A custom/edited role can narrow, never exceed, its base role's database ceiling.
  return new Set(rolePermissions.filter((p): p is Permission => ceiling.has(p as Permission)));
}

export function isPermission(p: string): p is Permission {
  return (PERMISSIONS as readonly string[]).includes(p);
}
