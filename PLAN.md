# FarmFete Stay CRM — PLAN.md (v2)

> **Status:** plan only, waiting for sign-off on §7 (especially the 🔴 items) and on the release split in §6.1. No application code written.
> **v2 date:** 18 Nov 2026. Supersedes v1 (13 Nov).
> **Inputs:** the v1 questionnaire answers (A–H) and the 18 Nov implementation spec ("FarmFete operating system: build specification"). Spec requirement IDs (DASH-01, B-S04, G-S03, TEST-02 …) are used throughout so every design choice traces back.

## 0. How decisions are handled

**Authority rule (from the spec, adopted as-is):** Shivam's confirmed answers govern business behaviour. Everything in the spec's implementation section is a *proposal*. Nothing proposed or unresolved becomes production automation by accident.

Every requirement in this plan is tagged:

| Tag | Meaning |
|---|---|
| **[C]** | Confirmed answer from A–H. Build it. |
| **[P]** | Proposed (spec or me). Build it switched off or as a sandbox until approved in §7. |
| **[O]** | Open decision. The affected feature is **gated in the database** (`DecisionRecord.gatedFeatures`), so it can't be switched on until the decision is approved. Independent work continues. |

### 0.1 What changed from v1, and why

| Area | v1 | v2 | Driver |
|---|---|---|---|
| Tenancy | One org, property-scoped | **True multi-tenant SaaS**: Organization → LegalEntity → Property → Unit. RLS on organisation, plus property-assignment checks | A1 [C], A-S01 |
| Inventory | Date ranges `[checkIn, checkOut)` | **Timestamp ranges with a cleaning buffer**: `[startAt, endAt + 2h)`. Needed for the 2-hour buffer, day events and early/late changes | B11 [C], B13 [C], B-S02 |
| What is sold | UnitType → Unit | **Product → ProductUnit → Unit**. Entire Farm is a virtual product claiming all three units, never a fourth asset | B1 [C], B-S01 |
| Payment rule | Advance %, balance at check-in | **100% verified payment before confirmation, online and offline.** Only in-stay extras are settled at checkout (separate EXTRAS folio) | B3/B5 [C], B-S04 |
| Gateway | Razorpay | **Provider adapter**; Paytm / PhonePe candidates | D1 [P], D-S01 |
| Revenue | Nightly accrual | **Cash basis**: revenue when a receipt is verified. Stay-date metrics (occupancy/ADR/RevPAR) reported separately | C1 [C], G-S01, G-S09 |
| Tax | Inclusive display | **+GST display**; tax profile per legal entity, signed off by a qualified reviewer before live invoices | C2 [C], C4/C5 [O] |
| Late payment after lost inventory | Auto-refund | **PAYMENT_CONFLICT** review state; no automatic refund promise | B-S05 |
| Cancellations/refunds | Automated per tiers | **Calculated as an internal preview only**; guest self-cancel and refund automation gated until the policies PDF is signed | D [P], DEC-04 |
| Roles | Fixed enum incl. Accountant | **Editable roles** with permission sets; no accountant login; books admin-only, exports audited | A2/A4 [C], A-S02/03 |
| Staff auth | Password (+TOTP owner) | **Individual logins with editable PINs** on own devices, plus password+TOTP for admin and high-risk actions | A2 [C], A-S04 |
| New modules | — | **Tasks & checklists** (daily → yearly), **maintenance assets/AMC/work orders**, **full kitchen inventory & recipes with cost per person per meal**, **attendance & payroll**, **on-the-spot expenses & weekly cash handover**, **Google Sheets mirror**, **imports**, **decision register** | E3, E5, E6, E7, G2, F4 [C] |
| Offline | Photo queue only | **Offline queue** (PWA) for expenses, task evidence, attendance; money/inventory commitments need the live server | E8 [C], H-S06 |
| Notifications | WhatsApp + email to guests | **Guests on WhatsApp only.** Email for admin/managers, including the end-of-day digest | F2 [C] |
| Schema | 67 models | **131 models, 83 enums**, still validated against Prisma's current validator | — |

### 0.2 Stack (unchanged unless noted)

Next.js (App Router) + TypeScript; PostgreSQL 15+ in ap-south-1 (Mumbai) via Prisma; `pg-boss` jobs in the same database; private S3-compatible storage for IDs/bills/evidence; **PWA** staff app with an IndexedDB offline queue; **payment provider adapter** (first provider per Q3); **WhatsApp adapter** (AiSensy or Meta Cloud API, Q24); transactional email for admin; **Google Sheets API** export worker. All money is integer paise; quantities are `Decimal(14,3)` in each item's base unit; all scheduling is in the property's timezone (`Asia/Kolkata` for FarmFete).

---

## 1. Modules

The 15 modules you asked for, plus six that the answers made mandatory. "Owns" = the only module allowed to write those tables.

| # | Module | Owns (main tables) | Scope (spec IDs, answer refs) |
|---|---|---|---|
| 1 | **Property & Content** | Property, PropertyEntityPeriod, Page, MediaAsset, Amenity, Faq, Policy | Onboarding wizard & readiness screen (A-S06); versioned policies with DRAFT → PROPOSED → APPROVED; editable house rules (B12 [C]); pets yes, smoking outside (B12 [C]) |
| 2 | **Units & Availability** | Unit, Product, ProductUnit, ResourceClaim, InventoryBlock, ChannelConnector, ChannelReservation | 3 units + Entire Farm (B1 [C]); editable names/capacity; 2h buffer (B11 [C]); iCal import/export for Airbnb, Booking.com, MakeMyTrip, Agoda, familyfarms.in with freshness monitoring (B8 [C], B-S07/08); admin approval of channel bookings (B8 [C]) |
| 3 | **Pricing** | MealPlanDef, AgeBand, RatePlan, Season, SeasonRate, DailyRate, PricingRule, TaxProfile, TaxRule, AddOn, Coupon, Quote, QuoteLine | Rate card import (C10, rate card PDF pending); per-person meal plans (C9 [C]); age bands (C8 [C], boundary DEC-09); dynamic ±% rules with admin-set factors (C10 [C], C-S03); +GST display (C2 [C]); discount caps by role (C11 [C], B13 [C]); versioned reproducible quotes (B-S06) |
| 4 | **Public Site** | (reads 1, 2, 3, 12) | Property pages, units, gallery, dining, events, reviews (≥4★ + admin approval), FAQ, enquiry form, instant book + request-to-book (B7 [C]); FarmFete brand palette green/ivory/navy (H4 [C]) |
| 5 | **Booking Engine & Payments** | Booking, BookingProduct, BookingStatusHistory, PaymentProviderAccount, PaymentIntent, Receipt, ReceiptAllocation, Refund, Settlement, WebhookEvent | Confirmation gate (B-S04); manual holds ≤24h (B4 [C], B-S05); checkout holds; payment-conflict review; offline receipt verification (D-S03); refunds state machine (D-S06), gated |
| 6 | **Guest Portal** | GuestSession, OtpChallenge (+ reads) | OTP access scoped per booking; pre-arrival form (E-S01); meal choices; in-stay orders; extras folio & payment; invoice; WhatsApp-linked; DPDP "delete my data" (H3 [C]) |
| 7 | **Notifications** | NotificationTemplate, AutomationRule, Notification, Message, DigestRun | Guest WhatsApp templates (F2 [C]); admin/manager email incl. end-of-day digest (F2/F3 [C], DASH-08); owner alerts on every booking, payment and expense (F3 [C]); suppression on cancel/edit (F-S06) |
| 8 | **Bookings Back-office** | Folio, FolioLine, Invoice, InvoiceLine, InvoiceReceiptLink, ServiceRequest, NumberSequence | Next-30-days boards (DASH-01/02); calendar; edits/extensions/split stays/unit moves (atomic); STAY + EXTRAS folios; invoices & credit notes INV/2026-27/0001 per entity & FY (C13 [C], C-S05); night-audit exception screen (B-S12) |
| 9 | **Caretaker Panel** | GuestIdDocument, ForeignGuestReport (+ writes via services) | Arrival board (B-S11); check-in/out; primary-guest IDs (E1, DEC-05); 120-day ID deletion; foreign-national tag (E2 [C]) + compliance task (§7 Q11); in-house requests; cash entries |
| 10 | **Kitchen Panel** | MenuItem, Recipe, RecipeLine, FixedMenu, MealService, KitchenOrder, KitchenOrderItem | Fixed menu + à la carte (E4 [C]); meal board by date/meal/diet/allergy (E-S08); orders → folio (E-S09); no alcohol (E4 [C]); food tax 5%/18% per approved profile (E4 [C]) |
| 11 | **CRM (Contacts + Enquiries)** | Contact, ContactConsent, ContactNote, Enquiry, EnquiryDate, ImportBatch, ImportRow, DataRequest | One contact, many enquiries and stays (F-S01); date-interest board (F-S02); import ~1,500 contacts + ~1,000 enquiries (F4 [C], F-S03); consent tracked, unknown stays unknown |
| 12 | **Reviews** | ReviewInvite, Review | Invite every departed guest; parse stars + text (F5 [C]); publish on the FarmFete site only if ≥4★ **and** admin-approved (F5 [C]); everything else feeds improvement tasks (F-S07/08) |
| 13 | **Accounts & P&L** | LedgerAccount, JournalEntry, JournalLine, FiscalPeriod, Vendor, Expense, ExpenseAllocation, AllocationRule, RecurringExpenseTemplate, RecurringOccurrence, Disbursement, CashHandover, Transfer, BankStatementImport, BankStatementLine, ReconciliationMatch | Cash-basis operational ledger with export (C1/G3 [C]); per-custodian cash books; weekly handover to admin (E6 [C]); on-the-spot expenses incl. staff-paid (E6 [C]); reimbursements; supplier advances; forecasts (DASH-03); bank recon; month-end close (G-S13) |
| 14 | **Dashboards & Reports** | SQL views / materialised views; DigestRun | DASH-01 … DASH-08; cash-basis P&L by month/property/category; stay-date KPIs kept separate (G-S08/09); portfolio roll-up excluding internal transfers (DASH-07) |
| 15 | **Admin & Users** | Organization, User, StaffSession, Role, Membership, MembershipProperty, AuditLog, SupportAccessGrant, IdempotencyKey | Editable roles & PINs (A2 [C]); admin-only books (A4 [C]); time-limited, audited support access (A-S05); SaaS tenant onboarding (Phase 3, H-S14) |
| 16 | **Tasks & Housekeeping** *(new)* | TaskTemplate, ChecklistVersion, Task, TaskEvidence | Booking-triggered + recurring + ad-hoc tasks; daily stay-over service + checkout clean (E3 [C]); daily / weekly / monthly / quarterly / semi-annual / yearly checklists (E3 [C]); photo evidence, QA verification, reopen (E-S02 … E-S05) |
| 17 | **Maintenance & Assets** *(new)* | Asset, AmcContract, MeterReading, WorkOrder, InventoryBlock | Asset register with QR; AMCs (RO, generator, pumps) (E3 [C]); incident → estimate → approval → work → inspection → close (E-S06/07); blocks unsafe units |
| 18 | **Kitchen Inventory & Purchasing** *(new)* | StockItem, UnitConversion, StockLocation, StockLevelRule, StockBatch, StockMovement, StockCount, StockCountLine, PurchaseOrder, PurchaseOrderLine, GoodsReceipt, GoodsReceiptLine | End-to-end stocking, provisions, consumption (E5 [C]); **spend per person per meal** (E5 [C], E-S12); farm-to-kitchen produce; waste; counts with variance |
| 19 | **People: Attendance & Payroll** *(new)* | StaffProfile, Shift, OnsiteChallenge, AttendanceEvent, StaffRequest, PayrollPeriod, PayrollLine | Digital sign-in/out resistant to remote faking: geofence + rotating on-site QR + selfie + review (E7 [C], E-S15); completed-work photos at sign-out (E7 [C]); payroll preview → approve → lock → pay (E-S17) |
| 20 | **Imports, Exports & Sheets** *(new)* | ImportBatch/Row, ExportTarget, ExportRun, ExportRecord | Staged imports with preview and reconciliation (F-S03); Google Sheets P&L mirror with fixed/variable, depreciation, interest and every expense category (G2 [C], G-S11/12) |
| 21 | **Decisions & Compliance** *(new)* | DecisionRecord, Policy (status), DataRequest | Decision register DEC-01 … DEC-09 with feature gates (spec 00); privacy register & retention jobs (H-S07); release gates (spec 90) |

Cross-cutting libraries: `money`, `dates` (property-local ↔ UTC instants), `tenancy` (Prisma extension setting `app.org_id` and `app.property_ids`), `rbac`, `audit`, `outbox`, `idempotency`, `sequences`, `decisions` (gate checks), `i18n` (English + Hindi + one local language, A5 [C]).

---

## 2. Data model

### 2.1 Conventions

- **Tenancy keys.** Every tenant table carries `organizationId` (the RLS isolation boundary). Every *property-scoped* table also carries `propertyId`, with a composite FK `(organizationId, propertyId) → Property(organizationId, id)` so the two can never disagree. Children reference parents by `(propertyId, id)` or `(organizationId, id)`, so cross-tenant references are impossible at the database level.
- **Deliberate refinement of "property_id on every tenant table".** Four groups of tables are organisation- or entity-scoped, with `propertyId` as an optional *dimension* instead of a required key:
  1. **Contacts & enquiries**: one guest can stay at several of an owner's properties (F-S01).
  2. **Ledger, accounts, payroll, tax profiles**: books belong to a **legal entity**, and one entity can run several properties (G-S02, DEC-07).
  3. **Expenses & vendors**: shared costs exist and must be allocated or shown as "unallocated" (G-S10).
  4. **Stock items**: master data shared across properties. Stock *movements and locations* are property-scoped.

  Every journal line, expense and allocation still carries the property dimension, so per-property P&L works (G4 [C]).
- **One inventory table** (`ResourceClaim`) holds bookings, checkout holds, manual holds, owner blocks, maintenance blocks and channel reservations.
- **Append-only money.** Journal entries/lines can't be updated or deleted; folio lines are void + replace; issued invoices are immutable; corrections are reversals or credit notes (G-S02, C-S05).
- **Snapshots.** Quotes store inputs + rule version; bookings store the policy snapshot; folio/invoice lines store tax rate; invoices store the seller identity at issue (DEC-07).
- **Idempotency everywhere it matters.** Webhooks (`WebhookEvent`), offline submissions (`IdempotencyKey`, `requestKey` columns), generated tasks (`occurrenceKey`), forecast bills (`RecurringOccurrence.occurrenceKey`), notifications (`dedupeKey`), Sheets rows (`ExportRecord`), refunds (`submissionKey`).
- **Decision gates.** Code paths for refunds, guest self-cancel, live tax invoices, child-rate rules, ID-policy enforcement, unpaid override and statutory reporting check `DecisionRecord.status = APPROVED` before running.

Entity map (abridged):

```
Organization ─< LegalEntity ─< Property ─< Unit >─ ProductUnit ─< Product
     │              │              └─< ResourceClaim (booking / holds / blocks / channel) ─> Unit
     │              ├─< LedgerAccount ─< JournalLine >─ JournalEntry
     │              ├─< TaxProfile ─< TaxRule
     │              └─< PayrollPeriod ─< PayrollLine >─ Membership
     ├─< Role ─< Membership >─ User          Membership ─< MembershipProperty >─ Property
     ├─< Contact ─< Enquiry ─< EnquiryDate   Contact ─< Booking
     └─< Vendor, StockItem, Expense ─< ExpenseAllocation

Booking ─< BookingProduct ─< ResourceClaim
Booking ─< Folio(STAY|EXTRAS) ─< FolioLine          Booking ─< Invoice ─< InvoiceLine
Receipt ─< ReceiptAllocation >─ Booking              Receipt ─> JournalEntry
Task ─< TaskEvidence      Asset ─< WorkOrder ─< Task      MealService ─< StockMovement
```

### 2.2 Prisma schema (complete)

**131 models, 83 enums**, validated with Prisma's current schema validator. A standalone copy is `schema.prisma` next to this file. The schema is generated from a compact source (`prisma/schema.dsl.prisma`) by a small script that adds tenant keys, composite uniques and back-relations, so those can't drift out of sync.

```prisma
// FarmFete Stay CRM — Prisma schema v2 (generated from prisma/schema.dsl.prisma)
//
// Tenancy:  Organization (SaaS customer) -> LegalEntity -> Property -> Unit.
//   @org  tables carry organizationId (RLS boundary).
//   @prop tables carry organizationId + propertyId; FK (organizationId, propertyId)
//         -> Property(organizationId, id) guarantees the two always agree.
//   Child rows reference parents by (propertyId, id) or (organizationId, id),
//   so a row can never point into another tenant.
// Money: integer paise.  Quantities: Decimal(14,3) in the item's base unit.
// Inventory: ResourceClaim time ranges [startAt, blockedUntil) incl. cleaning buffer.
// Raw SQL (exclusion constraints, CHECKs, triggers, RLS, views): prisma/sql/*.sql

generator client {
  provider        = "prisma-client"
  output          = "../src/generated/prisma"
  previewFeatures = ["postgresqlExtensions"]
}

datasource db {
  provider   = "postgresql" // URL in prisma.config.ts
  extensions = [btree_gist, citext, pg_trgm]
}

// ─────────────────────────────── ENUMS ───────────────────────────────

enum OrgStatus {
  TRIAL
  ACTIVE
  SUSPENDED
  OFFBOARDING
}

enum EntityType {
  PROPRIETORSHIP
  PARTNERSHIP
  LLP
  PRIVATE_LIMITED
  OTHER
}

enum BaseRole {
  OWNER_ADMIN
  MANAGER
  HOUSEKEEPING
  KITCHEN
  CUSTOM
}

enum MembershipStatus {
  INVITED
  ACTIVE
  SUSPENDED
  DEPARTED
}

enum DecisionStatus {
  OPEN
  PROPOSED
  APPROVED
  SUPERSEDED
}

enum ProductKind {
  STAY
  DAY_EVENT
}

enum ClaimKind {
  BOOKING
  MANUAL_HOLD
  CHECKOUT_HOLD
  OWNER_BLOCK
  MAINTENANCE
  CHANNEL
}

enum Readiness {
  DIRTY
  CLEANING
  INSPECTION
  READY
  MAINTENANCE_BLOCKED
}

enum ChannelKind {
  DIRECT
  AIRBNB
  BOOKING_COM
  MAKEMYTRIP
  AGODA
  FAMILYFARMS
  OTHER
}

enum ConnectorCapability {
  ICAL
  API
  MANUAL
}

enum ChannelReservationStatus {
  RECEIVED
  PENDING_APPROVAL
  APPROVED
  REJECTED
  CANCELLED
  CONFLICT
}

enum BookingStatus {
  AWAITING_PAYMENT // online checkout hold
  HELD // manual hold (manager/admin, <= 24h)
  CONFIRMED
  PRE_ARRIVAL
  CHECKED_IN
  CHECKED_OUT
  CLOSED
  HOLD_EXPIRED
  CANCELLED
  NO_SHOW
  PAYMENT_CONFLICT // money arrived but inventory/amount check failed
}

enum PaymentState {
  UNPAID
  PARTIALLY_PAID
  PAID
  OVERPAID
  REFUND_PENDING
}

enum BookingSource {
  WEBSITE
  PHONE
  WHATSAPP
  WALK_IN
  REFERRAL
  AGENT
  CHANNEL
  IMPORT
}

enum EnquiryStatus {
  NEW
  CONTACTED
  QUALIFIED
  QUOTED
  AWAITING_DECISION
  WON
  LOST
  EXPIRED
}

enum QuoteStatus {
  DRAFT
  SENT
  ACCEPTED
  EXPIRED
  SUPERSEDED
  WITHDRAWN
}

enum QuoteLineKind {
  ACCOMMODATION
  EXTRA_ADULT
  CHILD
  MEAL
  EVENT_FEE
  ADDON
  DISCOUNT
  TAX
}

enum MealType {
  BREAKFAST
  LUNCH
  SNACKS
  DINNER
}

enum DietType {
  VEG
  NON_VEG
  JAIN
  VEGAN
  EGGETARIAN
}

enum TaxCategory {
  ACCOMMODATION_WITH_MEALS
  ACCOMMODATION_ROOM_ONLY
  FOOD
  EVENT
  OTHER_SERVICE
  EXEMPT
}

enum TaxProfileStatus {
  DRAFT
  IN_REVIEW
  APPROVED
  RETIRED
}

enum TaxPointRule {
  UNDECIDED
  AT_RECEIPT
  AT_INVOICE
}

enum AddOnUnit {
  PER_STAY
  PER_NIGHT
  PER_GUEST
  PER_GUEST_NIGHT
  PER_HOUR
  PER_ITEM
}

enum DiscountType {
  PERCENT
  FLAT
}

enum PricingRuleKind {
  DEMAND_UPLIFT
  DEMAND_DISCOUNT
  LEAD_TIME
  LENGTH_OF_STAY
  DAY_OF_WEEK
}

enum PolicyKind {
  CANCELLATION
  NO_SHOW
  EARLY_DEPARTURE
  REFUND
  HOUSE_RULES
  ID_CAPTURE
  CHILD_AGE
  PET
  SMOKING
  EVENT
  PRIVACY
  TERMS
}

enum PolicyStatus {
  DRAFT
  PROPOSED
  APPROVED
  RETIRED
}

enum FolioKind {
  STAY // prepaid in full before confirmation
  EXTRAS // accrued in-stay, settled at checkout
}

enum FolioLineKind {
  ACCOMMODATION
  EXTRA_GUEST
  MEAL
  ALA_CARTE
  ADDON
  EVENT
  DAMAGE
  LATE_CHECKOUT
  EARLY_CHECKIN
  CANCELLATION_FEE
  DISCOUNT
  ADJUSTMENT
}

enum PaymentProvider {
  PAYTM
  PHONEPE
  RAZORPAY
  MANUAL
}

enum IntentStatus {
  CREATED
  PENDING
  SUCCEEDED
  FAILED
  EXPIRED
  CANCELLED
}

enum ReceiptMethod {
  GATEWAY
  CASH
  UPI_TO_BANK
  BANK_TRANSFER
  CARD_POS
  CHEQUE
  CHANNEL_PAYOUT
}

enum ReceiptPurpose {
  STAY
  EXTRAS
  EVENT
  SECURITY_DEPOSIT
  OTHER
}

enum ReceiptStatus {
  PENDING_VERIFICATION
  VERIFIED
  REJECTED
  REVERSED
}

enum RefundStatus {
  REQUESTED
  CALCULATED
  APPROVAL_REQUIRED
  APPROVED
  SUBMITTED
  PROCESSING
  SUCCEEDED
  FAILED
  RECONCILIATION_NEEDED
  REJECTED
}

enum SettlementKind {
  GATEWAY
  CHANNEL
}

enum SettlementStatus {
  EXPECTED
  RECEIVED
  MATCHED
  EXCEPTION
}

enum InvoiceKind {
  TAX_INVOICE
  CREDIT_NOTE
  RECEIPT_VOUCHER
  REFUND_VOUCHER
  BILL_OF_SUPPLY
}

enum InvoiceStatus {
  DRAFT
  ISSUED
  VOIDED
}

enum AccountType {
  ASSET
  LIABILITY
  EQUITY
  INCOME
  EXPENSE
}

enum AccountSubtype {
  CASH
  BANK
  GATEWAY_CLEARING
  CHANNEL_RECEIVABLE
  GUEST_RECEIVABLE
  SUPPLIER_ADVANCE
  STAFF_ADVANCE
  INPUT_TAX
  WITHHOLDING_RECEIVABLE
  FIXED_ASSET
  ACCUMULATED_DEPRECIATION
  OTHER_ASSET
  OUTPUT_TAX
  TAX_SUSPENSE
  SECURITY_DEPOSIT
  ACCOUNTS_PAYABLE
  STAFF_PAYABLE
  SALARY_PAYABLE
  VOUCHER_LIABILITY
  LOAN
  OTHER_LIABILITY
  CAPITAL
  DRAWINGS
  RETAINED_EARNINGS
  ACCOMMODATION_REVENUE
  EVENT_REVENUE
  FOOD_REVENUE
  OTHER_REVENUE
  CONTRA_REVENUE
  DIRECT_COST
  STAFF_COST
  OPERATING_EXPENSE
  CHANNEL_COMMISSION
  GATEWAY_FEES
  DEPRECIATION
  INTEREST
}

enum CostBehaviour {
  FIXED
  VARIABLE
  NOT_APPLICABLE
}

enum JournalSource {
  RECEIPT
  RECEIPT_REVERSAL
  REFUND
  SETTLEMENT
  INVOICE
  CREDIT_NOTE
  CANCELLATION_RECLASS
  EXPENSE
  DISBURSEMENT
  CASH_HANDOVER
  TRANSFER
  PAYROLL
  DEPRECIATION
  OPENING_BALANCE
  MANUAL
  REVERSAL
}

enum PeriodStatus {
  OPEN
  CLOSING
  LOCKED
}

enum ExpenseStatus {
  DRAFT
  SUBMITTED
  NEEDS_EVIDENCE
  APPROVED
  REJECTED
  PARTIALLY_PAID
  PAID
  RECONCILED
  VOID
}

enum FundingSource {
  CASH_CUSTODY
  BANK
  STAFF_PERSONAL
  ON_CREDIT
  SUPPLIER_ADVANCE
}

enum DisbursementPurpose {
  EXPENSE_PAYMENT
  SUPPLIER_ADVANCE
  REIMBURSEMENT
  PAYROLL
  STAFF_ADVANCE
  OTHER
}

enum AllocationMethod {
  DIRECT
  EQUAL
  UNIT_NIGHTS
  CUSTOM_WEIGHTS
}

enum OccurrenceStatus {
  FORECAST
  COMMITTED
  ACTUALISED
  SKIPPED
}

enum HandoverStatus {
  INITIATED
  ACKNOWLEDGED
  DISPUTED
  RESOLVED
}

enum TaskKind {
  TURNOVER_CLEAN
  STAYOVER_SERVICE
  INSPECTION
  OPENING_CHECKLIST
  CLOSING_CHECKLIST
  PREVENTIVE_MAINTENANCE
  AMC_SERVICE
  REPAIR
  PURCHASE
  STOCK_COUNT
  GUEST_REQUEST
  ADMIN
  OTHER
}

enum TaskState {
  SCHEDULED
  ASSIGNED
  ACCEPTED
  IN_PROGRESS
  BLOCKED
  SUBMITTED
  APPROVED
  REOPENED
  CANCELLED
}

enum Priority {
  LOW
  NORMAL
  HIGH
  CRITICAL
}

enum WorkOrderState {
  REPORTED
  TRIAGED
  ESTIMATED
  APPROVED
  SCHEDULED
  PARTS_ORDERED
  IN_PROGRESS
  INSPECTION
  CLOSED
  CANCELLED
}

enum MealPopulation {
  GUEST
  STAFF
  VENDOR
}

enum MealServiceStatus {
  PLANNED
  LOCKED
  SERVED
  CANCELLED
}

enum KitchenOrderStatus {
  REQUESTED
  ACCEPTED
  PREPARING
  SERVED
  POSTED
  CANCELLED
}

enum StockMovementType {
  PURCHASE_RECEIPT
  FARM_HARVEST
  ISSUE
  RECIPE_CONSUMPTION
  TRANSFER_OUT
  TRANSFER_IN
  RETURN_TO_VENDOR
  WASTE
  COUNT_ADJUSTMENT
}

enum ValuationMethod {
  FIFO
  WEIGHTED_AVERAGE
}

enum PurchaseOrderStatus {
  DRAFT
  REQUESTED
  APPROVED
  ORDERED
  PARTIALLY_RECEIVED
  RECEIVED
  CANCELLED
}

enum AttendanceEventType {
  SIGN_IN
  SIGN_OUT
}

enum VerificationState {
  UNVERIFIED
  VERIFIED
  FLAGGED
  REJECTED
}

enum StaffRequestKind {
  LEAVE
  MISSED_PUNCH
  OVERTIME
  CORRECTION
}

enum RequestStatus {
  PENDING
  APPROVED
  REJECTED
  CANCELLED
}

enum PayBasis {
  MONTHLY
  DAILY
  HOURLY
}

enum PayrollStatus {
  PREVIEW
  IN_REVIEW
  APPROVED
  LOCKED
  PAID
  REOPENED
}

enum ConsentPurpose {
  TRANSACTIONAL_WHATSAPP
  MARKETING_WHATSAPP
  MARKETING_EMAIL
  REVIEW_PUBLICATION
  DATA_PROCESSING
}

enum ConsentState {
  GRANTED
  DENIED
  WITHDRAWN
  UNKNOWN
}

enum Channel {
  WEBSITE
  WHATSAPP
  PHONE
  EMAIL
  INSTAGRAM
  WALK_IN
  OTA
  REFERRAL
  IMPORT
}

enum MessageState {
  DRAFTED
  QUEUED
  SENT
  DELIVERED
  READ
  FAILED
  UNKNOWN
}

enum MessageDirection {
  INBOUND
  OUTBOUND
}

enum NotificationChannel {
  WHATSAPP
  EMAIL
  SMS
  IN_APP
}

enum ReviewState {
  NEW
  TRIAGED
  ACTION_ASSIGNED
  RESOLVED
}

enum PublishState {
  NOT_ELIGIBLE
  AWAITING_APPROVAL
  PUBLISHED
  REJECTED
  WITHDRAWN
}

enum ImportKind {
  CONTACTS
  ENQUIRIES
  BOOKINGS
  OPENING_BALANCES
  STOCK_ITEMS
  ASSETS
}

enum ImportStatus {
  STAGED
  MAPPED
  VALIDATED
  PREVIEWED
  APPROVED
  IMPORTING
  COMPLETED
  FAILED
}

enum ImportRowStatus {
  VALID
  INVALID
  DUPLICATE_CANDIDATE
  IMPORTED
  SKIPPED
}

enum JobStatus {
  QUEUED
  RUNNING
  SUCCEEDED
  FAILED
}

enum DataRequestKind {
  EXPORT
  DELETE
}

enum IdType {
  AADHAAR
  PASSPORT
  DRIVING_LICENCE
  VOTER_ID
  OTHER
}

enum MediaKind {
  IMAGE
  VIDEO
  DOCUMENT
}

enum PageStatus {
  DRAFT
  PUBLISHED
}

enum ServiceRequestKind {
  GUEST_REQUEST
  LOST_FOUND
  DAMAGE_REPORT
  COMPLAINT
}

// ───────────────────────────── PLATFORM ─────────────────────────────

model Organization {
  id                        String                     @id @default(uuid()) @db.Uuid
  name                      String
  slug                      String                     @unique
  status                    OrgStatus                  @default(TRIAL)
  baseCurrency              String                     @default("INR")
  planCode                  String? // SaaS plan / entitlements (Phase 3)
  propertyQuota             Int                        @default(1)
  createdAt                 DateTime                   @default(now())
  updatedAt                 DateTime                   @updatedAt
  legalEntities             LegalEntity[]              @relation("LegalEntity_organization")
  properties                Property[]                 @relation("Property_organization")
  roles                     Role[]                     @relation("Role_organization")
  memberships               Membership[]               @relation("Membership_organization")
  auditLogs                 AuditLog[]                 @relation("AuditLog_organization")
  supportAccessGrants       SupportAccessGrant[]       @relation("SupportAccessGrant_organization")
  decisionRecords           DecisionRecord[]           @relation("DecisionRecord_organization")
  numberSequences           NumberSequence[]           @relation("NumberSequence_organization")
  idempotencyKeys           IdempotencyKey[]           @relation("IdempotencyKey_organization")
  taxProfiles               TaxProfile[]               @relation("TaxProfile_organization")
  taxRules                  TaxRule[]                  @relation("TaxRule_organization")
  contacts                  Contact[]                  @relation("Contact_organization")
  contactConsents           ContactConsent[]           @relation("ContactConsent_organization")
  contactNotes              ContactNote[]              @relation("ContactNote_organization")
  enquiries                 Enquiry[]                  @relation("Enquiry_organization")
  enquiryDates              EnquiryDate[]              @relation("EnquiryDate_organization")
  messages                  Message[]                  @relation("Message_organization")
  importBatches             ImportBatch[]              @relation("ImportBatch_organization")
  importRows                ImportRow[]                @relation("ImportRow_organization")
  guestSessions             GuestSession[]             @relation("GuestSession_organization")
  otpChallenges             OtpChallenge[]             @relation("OtpChallenge_organization")
  dataRequests              DataRequest[]              @relation("DataRequest_organization")
  paymentProviderAccounts   PaymentProviderAccount[]   @relation("PaymentProviderAccount_organization")
  settlements               Settlement[]               @relation("Settlement_organization")
  settlementLines           SettlementLine[]           @relation("SettlementLine_organization")
  notificationTemplates     NotificationTemplate[]     @relation("NotificationTemplate_organization")
  automationRules           AutomationRule[]           @relation("AutomationRule_organization")
  notifications             Notification[]             @relation("Notification_organization")
  stockItems                StockItem[]                @relation("StockItem_organization")
  unitConversions           UnitConversion[]           @relation("UnitConversion_organization")
  vendors                   Vendor[]                   @relation("Vendor_organization")
  ledgerAccounts            LedgerAccount[]            @relation("LedgerAccount_organization")
  journalEntries            JournalEntry[]             @relation("JournalEntry_organization")
  journalLines              JournalLine[]              @relation("JournalLine_organization")
  fiscalPeriods             FiscalPeriod[]             @relation("FiscalPeriod_organization")
  allocationRules           AllocationRule[]           @relation("AllocationRule_organization")
  expenses                  Expense[]                  @relation("Expense_organization")
  expenseAllocations        ExpenseAllocation[]        @relation("ExpenseAllocation_organization")
  recurringExpenseTemplates RecurringExpenseTemplate[] @relation("RecurringExpenseTemplate_organization")
  recurringOccurrences      RecurringOccurrence[]      @relation("RecurringOccurrence_organization")
  disbursements             Disbursement[]             @relation("Disbursement_organization")
  cashHandovers             CashHandover[]             @relation("CashHandover_organization")
  transfers                 Transfer[]                 @relation("Transfer_organization")
  bankStatementImports      BankStatementImport[]      @relation("BankStatementImport_organization")
  bankStatementLines        BankStatementLine[]        @relation("BankStatementLine_organization")
  reconciliationMatches     ReconciliationMatch[]      @relation("ReconciliationMatch_organization")
  staffProfiles             StaffProfile[]             @relation("StaffProfile_organization")
  staffRequests             StaffRequest[]             @relation("StaffRequest_organization")
  payrollPeriods            PayrollPeriod[]            @relation("PayrollPeriod_organization")
  payrollLines              PayrollLine[]              @relation("PayrollLine_organization")
  exportTargets             ExportTarget[]             @relation("ExportTarget_organization")
  exportRuns                ExportRun[]                @relation("ExportRun_organization")
  exportRecords             ExportRecord[]             @relation("ExportRecord_organization")
}

model User {
  id                  String               @id @default(uuid()) @db.Uuid
  email               String               @unique @db.Citext
  phone               String?              @unique
  name                String
  passwordHash        String? // argon2id; required for OWNER_ADMIN
  totpSecret          String? // encrypted; mandatory for OWNER_ADMIN
  isPlatformOperator  Boolean              @default(false) // SaaS operator staff; never implies tenant access
  isActive            Boolean              @default(true)
  lastLoginAt         DateTime?
  createdAt           DateTime             @default(now())
  updatedAt           DateTime             @updatedAt
  staffSessions       StaffSession[]       @relation("StaffSession_user")
  memberships         Membership[]         @relation("Membership_user")
  supportAccessGrants SupportAccessGrant[] @relation("SupportAccessGrant_operator")
}

model StaffSession {
  id             String    @id @default(uuid()) @db.Uuid
  userId         String    @db.Uuid
  user           User      @relation("StaffSession_user", fields: [userId], references: [id], onDelete: Cascade)
  tokenHash      String    @unique
  organizationId String?   @db.Uuid // active org
  authLevel      String // "pin" | "password" | "password+totp"
  deviceLabel    String?
  ip             String?
  expiresAt      DateTime
  revokedAt      DateTime?

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([userId])
}

// Raw provider callbacks, stored before the tenant is known.

model WebhookEvent {
  id             String    @id @default(uuid()) @db.Uuid
  provider       String
  eventId        String
  eventType      String
  organizationId String?   @db.Uuid
  payload        Json
  signatureOk    Boolean
  processedAt    DateTime?
  attempts       Int       @default(0)
  error          String?

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([provider, eventId])
  @@index([processedAt])
}

// ─────────────────────── TENANCY, ENTITIES & ACCESS ───────────────────────

model LegalEntity {
  id                      String                   @id @default(uuid()) @db.Uuid
  organizationId          String                   @db.Uuid
  organization            Organization             @relation("LegalEntity_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  name                    String
  entityType              EntityType
  gstin                   String?
  gstStatus               String // "unregistered" | "applied" | "registered"
  stateCode               String
  address                 String
  panLast4                String?
  invoicePrefix           String                   @default("INV")
  effectiveFrom           DateTime                 @db.Date
  effectiveTo             DateTime?                @db.Date
  isActive                Boolean                  @default(true)
  createdAt               DateTime                 @default(now())
  updatedAt               DateTime                 @updatedAt
  properties              Property[]               @relation("Property_legalEntity")
  propertyEntityPeriods   PropertyEntityPeriod[]   @relation("PropertyEntityPeriod_legalEntity")
  taxProfiles             TaxProfile[]             @relation("TaxProfile_legalEntity")
  paymentProviderAccounts PaymentProviderAccount[] @relation("PaymentProviderAccount_legalEntity")
  receipts                Receipt[]                @relation("Receipt_legalEntity")
  invoices                Invoice[]                @relation("Invoice_legalEntity")
  ledgerAccounts          LedgerAccount[]          @relation("LedgerAccount_legalEntity")
  journalEntries          JournalEntry[]           @relation("JournalEntry_legalEntity")
  fiscalPeriods           FiscalPeriod[]           @relation("FiscalPeriod_legalEntity")
  expenses                Expense[]                @relation("Expense_legalEntity")
  disbursements           Disbursement[]           @relation("Disbursement_legalEntity")
  transfers               Transfer[]               @relation("Transfer_legalEntity")
  staffProfiles           StaffProfile[]           @relation("StaffProfile_legalEntity")
  payrollPeriods          PayrollPeriod[]          @relation("PayrollPeriod_legalEntity")

  @@unique([organizationId, id])
}

model Property {
  id                    String       @id @default(uuid()) @db.Uuid
  organizationId        String       @db.Uuid
  organization          Organization @relation("Property_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  legalEntityId         String       @db.Uuid
  legalEntity           LegalEntity  @relation("Property_legalEntity", fields: [organizationId, legalEntityId], references: [organizationId, id], onDelete: Restrict)
  slug                  String
  name                  String
  timezone              String       @default("Asia/Kolkata")
  currency              String       @default("INR")
  addressLine1          String
  addressLine2          String?
  city                  String
  state                 String
  pincode               String
  latitude              Decimal?     @db.Decimal(9, 6)
  longitude             Decimal?     @db.Decimal(9, 6)
  geofenceMeters        Int          @default(150) // attendance
  phone                 String
  email                 String
  checkInTime           String       @default("12:30")
  checkOutTime          String       @default("10:30")
  turnoverBufferMinutes Int          @default(120)
  manualHoldMaxHours    Int          @default(24)
  checkoutHoldMinutes   Int          @default(15) // DEC: online hold duration not yet approved
  pricesIncludeTax      Boolean      @default(false) // C2: shown +GST
  settings              Json         @default("{}")
  isActive              Boolean      @default(true)

  createdAt              DateTime               @default(now())
  updatedAt              DateTime               @updatedAt
  propertyEntityPeriods  PropertyEntityPeriod[] @relation("PropertyEntityPeriod_property")
  membershipProperties   MembershipProperty[]   @relation("MembershipProperty_property")
  pages                  Page[]                 @relation("Page_property")
  mediaAssets            MediaAsset[]           @relation("MediaAsset_property")
  amenities              Amenity[]              @relation("Amenity_property")
  productAmenities       ProductAmenity[]       @relation("ProductAmenity_property")
  faqs                   Faq[]                  @relation("Faq_property")
  policies               Policy[]               @relation("Policy_property")
  units                  Unit[]                 @relation("Unit_property")
  products               Product[]              @relation("Product_property")
  productUnits           ProductUnit[]          @relation("ProductUnit_property")
  resourceClaims         ResourceClaim[]        @relation("ResourceClaim_property")
  inventoryBlocks        InventoryBlock[]       @relation("InventoryBlock_property")
  channelConnectors      ChannelConnector[]     @relation("ChannelConnector_property")
  channelReservations    ChannelReservation[]   @relation("ChannelReservation_property")
  mealPlanDefs           MealPlanDef[]          @relation("MealPlanDef_property")
  ageBands               AgeBand[]              @relation("AgeBand_property")
  ratePlans              RatePlan[]             @relation("RatePlan_property")
  seasons                Season[]               @relation("Season_property")
  seasonRates            SeasonRate[]           @relation("SeasonRate_property")
  dailyRates             DailyRate[]            @relation("DailyRate_property")
  pricingRules           PricingRule[]          @relation("PricingRule_property")
  addOns                 AddOn[]                @relation("AddOn_property")
  coupons                Coupon[]               @relation("Coupon_property")
  couponRedemptions      CouponRedemption[]     @relation("CouponRedemption_property")
  quotes                 Quote[]                @relation("Quote_property")
  quoteLines             QuoteLine[]            @relation("QuoteLine_property")
  bookings               Booking[]              @relation("Booking_property")
  bookingProducts        BookingProduct[]       @relation("BookingProduct_property")
  bookingGuests          BookingGuest[]         @relation("BookingGuest_property")
  guestIdDocuments       GuestIdDocument[]      @relation("GuestIdDocument_property")
  foreignGuestReports    ForeignGuestReport[]   @relation("ForeignGuestReport_property")
  bookingStatusHistories BookingStatusHistory[] @relation("BookingStatusHistory_property")
  folios                 Folio[]                @relation("Folio_property")
  folioLines             FolioLine[]            @relation("FolioLine_property")
  serviceRequests        ServiceRequest[]       @relation("ServiceRequest_property")
  paymentIntents         PaymentIntent[]        @relation("PaymentIntent_property")
  receipts               Receipt[]              @relation("Receipt_property")
  receiptAllocations     ReceiptAllocation[]    @relation("ReceiptAllocation_property")
  refunds                Refund[]               @relation("Refund_property")
  invoices               Invoice[]              @relation("Invoice_property")
  invoiceLines           InvoiceLine[]          @relation("InvoiceLine_property")
  invoiceReceiptLinks    InvoiceReceiptLink[]   @relation("InvoiceReceiptLink_property")
  digestRuns             DigestRun[]            @relation("DigestRun_property")
  taskTemplates          TaskTemplate[]         @relation("TaskTemplate_property")
  checklistVersions      ChecklistVersion[]     @relation("ChecklistVersion_property")
  tasks                  Task[]                 @relation("Task_property")
  taskEvidences          TaskEvidence[]         @relation("TaskEvidence_property")
  assets                 Asset[]                @relation("Asset_property")
  amcContracts           AmcContract[]          @relation("AmcContract_property")
  meterReadings          MeterReading[]         @relation("MeterReading_property")
  workOrders             WorkOrder[]            @relation("WorkOrder_property")
  stockLocations         StockLocation[]        @relation("StockLocation_property")
  stockLevelRules        StockLevelRule[]       @relation("StockLevelRule_property")
  stockBatches           StockBatch[]           @relation("StockBatch_property")
  stockMovements         StockMovement[]        @relation("StockMovement_property")
  stockCounts            StockCount[]           @relation("StockCount_property")
  stockCountLines        StockCountLine[]       @relation("StockCountLine_property")
  purchaseOrders         PurchaseOrder[]        @relation("PurchaseOrder_property")
  purchaseOrderLines     PurchaseOrderLine[]    @relation("PurchaseOrderLine_property")
  goodsReceipts          GoodsReceipt[]         @relation("GoodsReceipt_property")
  goodsReceiptLines      GoodsReceiptLine[]     @relation("GoodsReceiptLine_property")
  menuItems              MenuItem[]             @relation("MenuItem_property")
  recipes                Recipe[]               @relation("Recipe_property")
  recipeLines            RecipeLine[]           @relation("RecipeLine_property")
  fixedMenus             FixedMenu[]            @relation("FixedMenu_property")
  mealServices           MealService[]          @relation("MealService_property")
  kitchenOrders          KitchenOrder[]         @relation("KitchenOrder_property")
  kitchenOrderItems      KitchenOrderItem[]     @relation("KitchenOrderItem_property")
  shifts                 Shift[]                @relation("Shift_property")
  onsiteChallenges       OnsiteChallenge[]      @relation("OnsiteChallenge_property")
  attendanceEvents       AttendanceEvent[]      @relation("AttendanceEvent_property")
  reviewInvites          ReviewInvite[]         @relation("ReviewInvite_property")
  reviews                Review[]               @relation("Review_property")

  @@unique([organizationId, id])
  @@unique([organizationId, slug])
}

// Which legal entity operated a property when (entity change never rewrites history).

model PropertyEntityPeriod {
  id             String      @id @default(uuid()) @db.Uuid
  organizationId String      @db.Uuid
  propertyId     String      @db.Uuid
  property       Property    @relation("PropertyEntityPeriod_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  legalEntityId  String      @db.Uuid
  legalEntity    LegalEntity @relation("PropertyEntityPeriod_legalEntity", fields: [organizationId, legalEntityId], references: [organizationId, id], onDelete: Restrict)
  effectiveFrom  DateTime    @db.Date
  effectiveTo    DateTime?   @db.Date
  createdAt      DateTime    @default(now())
  updatedAt      DateTime    @updatedAt

  @@index([propertyId])
}

model Role {
  id                      String       @id @default(uuid()) @db.Uuid
  organizationId          String       @db.Uuid
  organization            Organization @relation("Role_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  key                     String
  name                    String
  baseRole                BaseRole
  permissions             String[] // "booking.create", "ledger.view", ...
  maxDiscountBp           Int          @default(0) // C11: manager 1000, admin 3000
  maxEventDiscountBp      Int          @default(0) // B13: 2500 (DEC-09)
  maxExpenseApprovalPaise Int          @default(0)
  isSystem                Boolean      @default(false)

  createdAt     DateTime       @default(now())
  updatedAt     DateTime       @updatedAt
  memberships   Membership[]   @relation("Membership_role")
  taskTemplates TaskTemplate[] @relation("TaskTemplate_role")

  @@unique([organizationId, id])
  @@unique([organizationId, key])
}

model Membership {
  id                  String           @id @default(uuid()) @db.Uuid
  organizationId      String           @db.Uuid
  organization        Organization     @relation("Membership_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  userId              String           @db.Uuid
  user                User             @relation("Membership_user", fields: [userId], references: [id], onDelete: Restrict)
  roleId              String           @db.Uuid
  role                Role             @relation("Membership_role", fields: [organizationId, roleId], references: [organizationId, id], onDelete: Restrict)
  displayName         String
  phone               String?
  preferredLanguage   String           @default("en")
  pinHash             String? // staff quick-unlock on their own device; never sole admin credential
  pinFailedCount      Int              @default(0)
  lockedUntil         DateTime?
  permissionOverrides Json?
  status              MembershipStatus @default(INVITED)
  activeFrom          DateTime         @db.Date
  activeTo            DateTime?        @db.Date

  createdAt                    DateTime             @default(now())
  updatedAt                    DateTime             @updatedAt
  membershipProperties         MembershipProperty[] @relation("MembershipProperty_membership")
  supportAccessGrants          SupportAccessGrant[] @relation("SupportAccessGrant_approvedBy")
  contactNotes                 ContactNote[]        @relation("ContactNote_author")
  enquiries                    Enquiry[]            @relation("Enquiry_assignee")
  receiptEnteredBies           Receipt[]            @relation("Receipt_enteredBy")
  receiptVerifiedBies          Receipt[]            @relation("Receipt_verifiedBy")
  refunds                      Refund[]             @relation("Refund_approvedBy")
  taskAssignees                Task[]               @relation("Task_assignee")
  taskVerifiers                Task[]               @relation("Task_verifier")
  workOrders                   WorkOrder[]          @relation("WorkOrder_owner")
  ledgerAccounts               LedgerAccount[]      @relation("LedgerAccount_custodian")
  expenses                     Expense[]            @relation("Expense_spentBy")
  disbursements                Disbursement[]       @relation("Disbursement_payee")
  cashHandoverInitiatedBies    CashHandover[]       @relation("CashHandover_initiatedBy")
  cashHandoverAcknowledgedBies CashHandover[]       @relation("CashHandover_acknowledgedBy")
  staffProfile                 StaffProfile?        @relation("StaffProfile_membership")
  shifts                       Shift[]              @relation("Shift_membership")
  attendanceEvents             AttendanceEvent[]    @relation("AttendanceEvent_membership")
  staffRequests                StaffRequest[]       @relation("StaffRequest_membership")
  payrollLines                 PayrollLine[]        @relation("PayrollLine_membership")

  @@unique([organizationId, id])
  @@unique([organizationId, userId])
}

model MembershipProperty {
  id             String     @id @default(uuid()) @db.Uuid
  organizationId String     @db.Uuid
  propertyId     String     @db.Uuid
  property       Property   @relation("MembershipProperty_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  membershipId   String     @db.Uuid
  membership     Membership @relation("MembershipProperty_membership", fields: [organizationId, membershipId], references: [organizationId, id], onDelete: Cascade)

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([membershipId, propertyId])
  @@index([propertyId])
}

model AuditLog {
  id                String       @id @default(uuid()) @db.Uuid
  organizationId    String       @db.Uuid
  organization      Organization @relation("AuditLog_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  propertyId        String?      @db.Uuid
  actorMembershipId String?      @db.Uuid
  actorUserId       String?      @db.Uuid
  actorKind         String // "staff" | "guest" | "system" | "support"
  action            String
  entityType        String
  entityId          String
  before            Json?
  after             Json?
  reason            String?
  requestId         String?
  effectiveAt       DateTime? // backdated corrections
  ip                String?

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([organizationId, entityType, entityId])
  @@index([organizationId, createdAt])
}

model SupportAccessGrant {
  id                     String       @id @default(uuid()) @db.Uuid
  organizationId         String       @db.Uuid
  organization           Organization @relation("SupportAccessGrant_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  operatorUserId         String       @db.Uuid
  operator               User         @relation("SupportAccessGrant_operator", fields: [operatorUserId], references: [id], onDelete: Restrict)
  approvedByMembershipId String       @db.Uuid
  approvedBy             Membership   @relation("SupportAccessGrant_approvedBy", fields: [organizationId, approvedByMembershipId], references: [organizationId, id], onDelete: Restrict)
  reason                 String
  scope                  String[] // never includes guest ID media
  expiresAt              DateTime
  revokedAt              DateTime?
  createdAt              DateTime     @default(now())
  updatedAt              DateTime     @updatedAt

  @@index([organizationId])
}

// Spec section 00. Features read gates from here; nothing unapproved goes live.

model DecisionRecord {
  id             String         @id @default(uuid()) @db.Uuid
  organizationId String         @db.Uuid
  organization   Organization   @relation("DecisionRecord_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  code           String // "DEC-03"
  questionRefs   String[] // ["C5"]
  question       String
  currentText    String
  options        Json?
  impact         String?
  ownerName      String?
  status         DecisionStatus @default(OPEN)
  approvedValue  Json?
  evidence       String?
  effectiveDate  DateTime?      @db.Date
  gatedFeatures  String[] // e.g. ["refund.auto", "tax.invoice.live"]

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([organizationId, code])
}

model NumberSequence {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  organization   Organization @relation("NumberSequence_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  legalEntityId  String?      @db.Uuid
  key            String // "invoice:<entity>:FY2026-27", "booking:2026", "receipt:<entity>:FY2026-27"
  prefix         String
  nextValue      Int          @default(1)

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([organizationId, key])
}

model IdempotencyKey {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  organization   Organization @relation("IdempotencyKey_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  key            String // client-generated request id (offline queue)
  route          String
  membershipId   String?      @db.Uuid
  responseStatus Int?
  responseBody   Json?
  expiresAt      DateTime

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([organizationId, key])
}

// ──────────────────────────── CONTENT ────────────────────────────

model Page {
  id             String     @id @default(uuid()) @db.Uuid
  organizationId String     @db.Uuid
  propertyId     String     @db.Uuid
  property       Property   @relation("Page_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  slug           String
  title          String
  blocks         Json
  seoTitle       String?
  seoDesc        String?
  status         PageStatus @default(DRAFT)
  publishedAt    DateTime?

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([propertyId, slug])
}

model MediaAsset {
  id                     String    @id @default(uuid()) @db.Uuid
  organizationId         String    @db.Uuid
  propertyId             String    @db.Uuid
  property               Property  @relation("MediaAsset_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  kind                   MediaKind
  storageKey             String    @unique
  isPrivate              Boolean   @default(false)
  mimeType               String
  bytes                  Int
  sha256                 String // duplicate-evidence detection
  width                  Int?
  height                 Int?
  capturedAt             DateTime?
  alt                    String?
  productId              String?   @db.Uuid
  product                Product?  @relation("MediaAsset_product", fields: [propertyId, productId], references: [propertyId, id], onDelete: Restrict)
  sortOrder              Int       @default(0)
  deleteDueAt            DateTime?
  deletedAt              DateTime?
  uploadedByMembershipId String?   @db.Uuid

  createdAt        DateTime          @default(now())
  updatedAt        DateTime          @updatedAt
  guestIdDocuments GuestIdDocument[] @relation("GuestIdDocument_media")
  receipts         Receipt[]         @relation("Receipt_attachment")
  taskEvidences    TaskEvidence[]    @relation("TaskEvidence_media")

  @@unique([propertyId, id])
  @@index([propertyId, sha256])
}

model Amenity {
  id             String   @id @default(uuid()) @db.Uuid
  organizationId String   @db.Uuid
  propertyId     String   @db.Uuid
  property       Property @relation("Amenity_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  name           String
  icon           String?
  category       String?
  sortOrder      Int      @default(0)

  createdAt        DateTime         @default(now())
  updatedAt        DateTime         @updatedAt
  productAmenities ProductAmenity[] @relation("ProductAmenity_amenity")

  @@unique([propertyId, id])
  @@unique([propertyId, name])
}

model ProductAmenity {
  id             String   @id @default(uuid()) @db.Uuid
  organizationId String   @db.Uuid
  propertyId     String   @db.Uuid
  property       Property @relation("ProductAmenity_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  productId      String   @db.Uuid
  product        Product  @relation("ProductAmenity_product", fields: [propertyId, productId], references: [propertyId, id], onDelete: Cascade)
  amenityId      String   @db.Uuid
  amenity        Amenity  @relation("ProductAmenity_amenity", fields: [propertyId, amenityId], references: [propertyId, id], onDelete: Cascade)

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([productId, amenityId])
  @@index([propertyId])
}

model Faq {
  id             String   @id @default(uuid()) @db.Uuid
  organizationId String   @db.Uuid
  propertyId     String   @db.Uuid
  property       Property @relation("Faq_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  question       String
  answer         String
  sortOrder      Int      @default(0)
  isPublished    Boolean  @default(true)
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt

  @@index([propertyId])
}

// Versioned. Nothing PROPOSED is shown to guests or used by automation.

model Policy {
  id                     String       @id @default(uuid()) @db.Uuid
  organizationId         String       @db.Uuid
  propertyId             String       @db.Uuid
  property               Property     @relation("Policy_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  kind                   PolicyKind
  version                Int
  status                 PolicyStatus @default(DRAFT)
  title                  String
  body                   String
  rules                  Json? // e.g. cancellation tiers, ID count, age bands
  decisionCode           String? // DecisionRecord that approved it
  approvedByMembershipId String?      @db.Uuid
  effectiveFrom          DateTime
  effectiveTo            DateTime?

  createdAt DateTime   @default(now())
  updatedAt DateTime   @updatedAt
  ratePlans RatePlan[] @relation("RatePlan_cancellationPolicy")

  @@unique([propertyId, id])
  @@unique([propertyId, kind, version])
}

// ───────────────────── INVENTORY & RESOURCES ─────────────────────

// Physical unit: Papa's Villa, The Vanity, The Nest.

model Unit {
  id             String    @id @default(uuid()) @db.Uuid
  organizationId String    @db.Uuid
  propertyId     String    @db.Uuid
  property       Property  @relation("Unit_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  code           String
  name           String
  bedrooms       Int
  bedConfig      String?
  baseOccupancy  Int
  maxAdults      Int
  maxChildren    Int
  maxOccupancy   Int
  accessibility  String?
  petsAllowed    Boolean   @default(true)
  readiness      Readiness @default(READY)
  isActive       Boolean   @default(true)
  sortOrder      Int       @default(0)

  createdAt       DateTime         @default(now())
  updatedAt       DateTime         @updatedAt
  productUnits    ProductUnit[]    @relation("ProductUnit_unit")
  resourceClaims  ResourceClaim[]  @relation("ResourceClaim_unit")
  inventoryBlocks InventoryBlock[] @relation("InventoryBlock_unit")
  taskTemplates   TaskTemplate[]   @relation("TaskTemplate_unit")
  tasks           Task[]           @relation("Task_unit")
  assets          Asset[]          @relation("Asset_unit")
  workOrders      WorkOrder[]      @relation("WorkOrder_unit")

  @@unique([propertyId, id])
  @@unique([propertyId, code])
}

// What is sold. A product claims one or more units (Entire Farm = all three).

model Product {
  id              String      @id @default(uuid()) @db.Uuid
  organizationId  String      @db.Uuid
  propertyId      String      @db.Uuid
  property        Property    @relation("Product_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  slug            String
  name            String
  kind            ProductKind
  description     String?
  isWholeProperty Boolean     @default(false)
  baseOccupancy   Int
  maxOccupancy    Int
  sellOnline      Boolean     @default(true)
  instantBook     Boolean     @default(true) // false = request-to-book
  isActive        Boolean     @default(true)
  sortOrder       Int         @default(0)

  createdAt         DateTime           @default(now())
  updatedAt         DateTime           @updatedAt
  mediaAssets       MediaAsset[]       @relation("MediaAsset_product")
  productAmenities  ProductAmenity[]   @relation("ProductAmenity_product")
  productUnits      ProductUnit[]      @relation("ProductUnit_product")
  channelConnectors ChannelConnector[] @relation("ChannelConnector_product")
  ratePlans         RatePlan[]         @relation("RatePlan_product")
  quoteLines        QuoteLine[]        @relation("QuoteLine_product")
  bookingProducts   BookingProduct[]   @relation("BookingProduct_product")

  @@unique([propertyId, id])
  @@unique([propertyId, slug])
}

model ProductUnit {
  id             String   @id @default(uuid()) @db.Uuid
  organizationId String   @db.Uuid
  propertyId     String   @db.Uuid
  property       Property @relation("ProductUnit_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  productId      String   @db.Uuid
  product        Product  @relation("ProductUnit_product", fields: [propertyId, productId], references: [propertyId, id], onDelete: Cascade)
  unitId         String   @db.Uuid
  unit           Unit     @relation("ProductUnit_unit", fields: [propertyId, unitId], references: [propertyId, id], onDelete: Restrict)

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([productId, unitId])
  @@index([propertyId])
}

// THE inventory table. Exclusion constraint forbids overlapping ACTIVE claims
// on a unit over [startAt, blockedUntil), where blockedUntil = endAt + buffer.

model ResourceClaim {
  id                   String              @id @default(uuid()) @db.Uuid
  organizationId       String              @db.Uuid
  propertyId           String              @db.Uuid
  property             Property            @relation("ResourceClaim_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  unitId               String              @db.Uuid
  unit                 Unit                @relation("ResourceClaim_unit", fields: [propertyId, unitId], references: [propertyId, id], onDelete: Restrict)
  kind                 ClaimKind
  startAt              DateTime            @db.Timestamptz(6)
  endAt                DateTime            @db.Timestamptz(6)
  blockedUntil         DateTime            @db.Timestamptz(6) // endAt + turnover buffer
  active               Boolean             @default(true)
  holdExpiresAt        DateTime?           @db.Timestamptz(6)
  bookingProductId     String?             @db.Uuid
  bookingProduct       BookingProduct?     @relation("ResourceClaim_bookingProduct", fields: [propertyId, bookingProductId], references: [propertyId, id], onDelete: Restrict)
  blockId              String?             @db.Uuid
  block                InventoryBlock?     @relation("ResourceClaim_block", fields: [propertyId, blockId], references: [propertyId, id], onDelete: Restrict)
  channelReservationId String?             @db.Uuid
  channelReservation   ChannelReservation? @relation("ResourceClaim_channelReservation", fields: [propertyId, channelReservationId], references: [propertyId, id], onDelete: Restrict)
  releasedAt           DateTime?
  releaseReason        String?

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([propertyId, unitId, startAt])
  @@index([active, holdExpiresAt])
}

model InventoryBlock {
  id                    String          @id @default(uuid()) @db.Uuid
  organizationId        String          @db.Uuid
  propertyId            String          @db.Uuid
  property              Property        @relation("InventoryBlock_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  unitId                String          @db.Uuid
  unit                  Unit            @relation("InventoryBlock_unit", fields: [propertyId, unitId], references: [propertyId, id], onDelete: Restrict)
  kind                  ClaimKind // OWNER_BLOCK | MAINTENANCE
  startAt               DateTime        @db.Timestamptz(6)
  endAt                 DateTime        @db.Timestamptz(6)
  reason                String
  workOrderId           String?         @db.Uuid
  workOrder             WorkOrder?      @relation("InventoryBlock_workOrder", fields: [propertyId, workOrderId], references: [propertyId, id], onDelete: Restrict)
  createdByMembershipId String          @db.Uuid
  isActive              Boolean         @default(true)
  createdAt             DateTime        @default(now())
  updatedAt             DateTime        @updatedAt
  resourceClaims        ResourceClaim[] @relation("ResourceClaim_block")

  @@unique([propertyId, id])
}

model ChannelConnector {
  id                     String              @id @default(uuid()) @db.Uuid
  organizationId         String              @db.Uuid
  propertyId             String              @db.Uuid
  property               Property            @relation("ChannelConnector_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  channel                ChannelKind
  capability             ConnectorCapability
  productId              String              @db.Uuid
  product                Product             @relation("ChannelConnector_product", fields: [propertyId, productId], references: [propertyId, id], onDelete: Restrict)
  listingRef             String?
  importUrl              String?
  exportToken            String              @unique
  credentialsRef         String? // secrets-manager key, never the secret
  freshnessTargetMinutes Int                 @default(60)
  lastFetchAt            DateTime?
  lastSuccessAt          DateTime?
  lastError              String?
  isActive               Boolean             @default(true)

  createdAt           DateTime             @default(now())
  updatedAt           DateTime             @updatedAt
  channelReservations ChannelReservation[] @relation("ChannelReservation_connector")

  @@unique([propertyId, id])
  @@unique([propertyId, channel, productId])
}

model ChannelReservation {
  id                     String                   @id @default(uuid()) @db.Uuid
  organizationId         String                   @db.Uuid
  propertyId             String                   @db.Uuid
  property               Property                 @relation("ChannelReservation_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  connectorId            String                   @db.Uuid
  connector              ChannelConnector         @relation("ChannelReservation_connector", fields: [propertyId, connectorId], references: [propertyId, id], onDelete: Restrict)
  externalId             String // iCal UID / channel booking id
  startAt                DateTime                 @db.Timestamptz(6)
  endAt                  DateTime                 @db.Timestamptz(6)
  guestName              String?
  grossPaise             Int?
  status                 ChannelReservationStatus @default(RECEIVED)
  bookingId              String?                  @db.Uuid
  booking                Booking?                 @relation("ChannelReservation_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Restrict)
  approvedByMembershipId String?                  @db.Uuid
  lastSeenAt             DateTime
  raw                    Json?

  createdAt      DateTime        @default(now())
  updatedAt      DateTime        @updatedAt
  resourceClaims ResourceClaim[] @relation("ResourceClaim_channelReservation")

  @@unique([propertyId, bookingId])
  @@unique([propertyId, id])
  @@unique([connectorId, externalId])
}

// ──────────────────────────── PRICING ────────────────────────────

model MealPlanDef {
  id              String     @id @default(uuid()) @db.Uuid
  organizationId  String     @db.Uuid
  propertyId      String     @db.Uuid
  property        Property   @relation("MealPlanDef_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  code            String // EP, CP, MAP, AP (configurable)
  name            String
  meals           MealType[]
  adultPricePaise Int // per person per night (C9)
  childPricePaise Int
  isActive        Boolean    @default(true)

  createdAt DateTime   @default(now())
  updatedAt DateTime   @updatedAt
  ratePlans RatePlan[] @relation("RatePlan_mealPlan")

  @@unique([propertyId, id])
  @@unique([propertyId, code])
}

model AgeBand {
  id                    String   @id @default(uuid()) @db.Uuid
  organizationId        String   @db.Uuid
  propertyId            String   @db.Uuid
  property              Property @relation("AgeBand_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  label                 String // "Infant", "Child", "Adult"
  minAge                Int // inclusive
  maxAge                Int? // inclusive; null = no upper bound. DEC-09 settles age 10.
  ratePercentBp         Int // 0 = free, 5000 = half, 10000 = adult
  countsTowardOccupancy Boolean  @default(true)
  policyVersion         Int
  createdAt             DateTime @default(now())
  updatedAt             DateTime @updatedAt

  @@index([propertyId])
}

model RatePlan {
  id                   String       @id @default(uuid()) @db.Uuid
  organizationId       String       @db.Uuid
  propertyId           String       @db.Uuid
  property             Property     @relation("RatePlan_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  code                 String
  name                 String
  productId            String       @db.Uuid
  product              Product      @relation("RatePlan_product", fields: [propertyId, productId], references: [propertyId, id], onDelete: Restrict)
  mealPlanId           String?      @db.Uuid
  mealPlan             MealPlanDef? @relation("RatePlan_mealPlan", fields: [propertyId, mealPlanId], references: [propertyId, id], onDelete: Restrict)
  isRefundable         Boolean      @default(true)
  cancellationPolicyId String?      @db.Uuid
  cancellationPolicy   Policy?      @relation("RatePlan_cancellationPolicy", fields: [propertyId, cancellationPolicyId], references: [propertyId, id], onDelete: Restrict)
  discountBp           Int          @default(0)
  minNights            Int          @default(1)
  isPublic             Boolean      @default(true)
  validFrom            DateTime?    @db.Date
  validTo              DateTime?    @db.Date
  isActive             Boolean      @default(true)

  createdAt       DateTime         @default(now())
  updatedAt       DateTime         @updatedAt
  seasonRates     SeasonRate[]     @relation("SeasonRate_ratePlan")
  dailyRates      DailyRate[]      @relation("DailyRate_ratePlan")
  pricingRules    PricingRule[]    @relation("PricingRule_ratePlan")
  quoteLines      QuoteLine[]      @relation("QuoteLine_ratePlan")
  bookingProducts BookingProduct[] @relation("BookingProduct_ratePlan")

  @@unique([propertyId, id])
  @@unique([propertyId, code])
}

model Season {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  propertyId     String       @db.Uuid
  property       Property     @relation("Season_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  name           String
  startDate      DateTime     @db.Date
  endDate        DateTime     @db.Date // exclusive
  priority       Int          @default(0)
  minNights      Int?
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt
  seasonRates    SeasonRate[] @relation("SeasonRate_season")

  @@unique([propertyId, id])
}

model SeasonRate {
  id               String   @id @default(uuid()) @db.Uuid
  organizationId   String   @db.Uuid
  propertyId       String   @db.Uuid
  property         Property @relation("SeasonRate_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  seasonId         String?  @db.Uuid
  season           Season?  @relation("SeasonRate_season", fields: [propertyId, seasonId], references: [propertyId, id], onDelete: Cascade)
  ratePlanId       String   @db.Uuid
  ratePlan         RatePlan @relation("SeasonRate_ratePlan", fields: [propertyId, ratePlanId], references: [propertyId, id], onDelete: Restrict)
  weekdayRatePaise Int
  weekendRatePaise Int
  extraAdultPaise  Int      @default(0)
  hourlyRatePaise  Int? // day events
  sourceDocument   String? // "Rate card PDF v1" — no rate invented

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([propertyId, seasonId, ratePlanId])
}

model DailyRate {
  id                String   @id @default(uuid()) @db.Uuid
  organizationId    String   @db.Uuid
  propertyId        String   @db.Uuid
  property          Property @relation("DailyRate_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  ratePlanId        String   @db.Uuid
  ratePlan          RatePlan @relation("DailyRate_ratePlan", fields: [propertyId, ratePlanId], references: [propertyId, id], onDelete: Restrict)
  date              DateTime @db.Date
  ratePaise         Int?
  minNights         Int?
  closedToArrival   Boolean  @default(false)
  closedToDeparture Boolean  @default(false)
  stopSell          Boolean  @default(false)
  source            String   @default("manual")

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([ratePlanId, date])
  @@index([propertyId])
}

// C10: exact factors set by admin; ranges are guard-rails, not random choices.

model PricingRule {
  id             String          @id @default(uuid()) @db.Uuid
  organizationId String          @db.Uuid
  propertyId     String          @db.Uuid
  property       Property        @relation("PricingRule_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  ratePlanId     String?         @db.Uuid
  ratePlan       RatePlan?       @relation("PricingRule_ratePlan", fields: [propertyId, ratePlanId], references: [propertyId, id], onDelete: Restrict)
  kind           PricingRuleKind
  name           String
  adjustBp       Int // +1500 .. +2000 uplift, -1000 .. -1500 discount
  minAllowedBp   Int
  maxAllowedBp   Int
  dateFrom       DateTime?       @db.Date
  dateTo         DateTime?       @db.Date
  params         Json?
  floorPaise     Int?
  ceilingPaise   Int?
  priority       Int             @default(0)
  isActive       Boolean         @default(true)
  createdAt      DateTime        @default(now())
  updatedAt      DateTime        @updatedAt

  @@index([propertyId])
}

model TaxProfile {
  id                     String           @id @default(uuid()) @db.Uuid
  organizationId         String           @db.Uuid
  organization           Organization     @relation("TaxProfile_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  legalEntityId          String           @db.Uuid
  legalEntity            LegalEntity      @relation("TaxProfile_legalEntity", fields: [organizationId, legalEntityId], references: [organizationId, id], onDelete: Restrict)
  name                   String
  status                 TaxProfileStatus @default(DRAFT)
  pricesIncludeTax       Boolean          @default(false)
  taxPointRule           TaxPointRule     @default(UNDECIDED) // DEC-03
  itcEnabled             Boolean          @default(false)
  effectiveFrom          DateTime         @db.Date
  effectiveTo            DateTime?        @db.Date
  reviewedBy             String? // qualified reviewer name
  approvedByMembershipId String?          @db.Uuid
  approvedAt             DateTime?
  testExamples           Json? // signed-off worked examples
  createdAt              DateTime         @default(now())
  updatedAt              DateTime         @updatedAt
  taxRules               TaxRule[]        @relation("TaxRule_taxProfile")

  @@unique([organizationId, id])
}

model TaxRule {
  id              String       @id @default(uuid()) @db.Uuid
  organizationId  String       @db.Uuid
  organization    Organization @relation("TaxRule_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  taxProfileId    String       @db.Uuid
  taxProfile      TaxProfile   @relation("TaxRule_taxProfile", fields: [organizationId, taxProfileId], references: [organizationId, id], onDelete: Cascade)
  category        TaxCategory
  minUnitDayPaise Int? // per unit per day value band
  maxUnitDayPaise Int?
  rateBp          Int
  sacCode         String?
  itcEligible     Boolean      @default(false)
  note            String?
  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt

  @@index([organizationId])
}

model AddOn {
  id             String      @id @default(uuid()) @db.Uuid
  organizationId String      @db.Uuid
  propertyId     String      @db.Uuid
  property       Property    @relation("AddOn_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  name           String
  description    String?
  pricePaise     Int
  unit           AddOnUnit
  taxCategory    TaxCategory
  needsKitchen   Boolean     @default(false)
  sellOnline     Boolean     @default(true)
  isActive       Boolean     @default(true)
  createdAt      DateTime    @default(now())
  updatedAt      DateTime    @updatedAt
  quoteLines     QuoteLine[] @relation("QuoteLine_addOn")

  @@unique([propertyId, id])
}

model Coupon {
  id                    String       @id @default(uuid()) @db.Uuid
  organizationId        String       @db.Uuid
  propertyId            String       @db.Uuid
  property              Property     @relation("Coupon_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  code                  String       @db.Citext
  type                  DiscountType
  value                 Int // bp or paise
  maxDiscountPaise      Int?
  validFrom             DateTime?
  validTo               DateTime?
  stayFrom              DateTime?    @db.Date
  stayTo                DateTime?    @db.Date
  appliesToKind         ProductKind?
  maxUses               Int?
  usesCount             Int          @default(0)
  stackable             Boolean      @default(false)
  isActive              Boolean      @default(true)
  createdByMembershipId String       @db.Uuid

  createdAt         DateTime           @default(now())
  updatedAt         DateTime           @updatedAt
  couponRedemptions CouponRedemption[] @relation("CouponRedemption_coupon")

  @@unique([propertyId, id])
  @@unique([propertyId, code])
}

model CouponRedemption {
  id             String    @id @default(uuid()) @db.Uuid
  organizationId String    @db.Uuid
  propertyId     String    @db.Uuid
  property       Property  @relation("CouponRedemption_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  couponId       String    @db.Uuid
  coupon         Coupon    @relation("CouponRedemption_coupon", fields: [propertyId, couponId], references: [propertyId, id], onDelete: Restrict)
  bookingId      String    @db.Uuid
  booking        Booking   @relation("CouponRedemption_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Restrict)
  discountPaise  Int
  releasedAt     DateTime?

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([bookingId, couponId])
  @@index([propertyId])
}

// Versioned, reproducible offer. Accepted versions are immutable.

model Quote {
  id                    String      @id @default(uuid()) @db.Uuid
  organizationId        String      @db.Uuid
  propertyId            String      @db.Uuid
  property              Property    @relation("Quote_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  enquiryId             String?     @db.Uuid
  enquiry               Enquiry?    @relation("Quote_enquiry", fields: [organizationId, enquiryId], references: [organizationId, id], onDelete: Restrict)
  contactId             String?     @db.Uuid
  contact               Contact?    @relation("Quote_contact", fields: [organizationId, contactId], references: [organizationId, id], onDelete: Restrict)
  quoteGroupId          String      @db.Uuid // all versions of one offer
  version               Int
  status                QuoteStatus @default(DRAFT)
  kind                  ProductKind
  startAt               DateTime    @db.Timestamptz(6)
  endAt                 DateTime    @db.Timestamptz(6)
  adults                Int
  childAges             Int[]
  attendees             Int?
  eventDetails          Json? // setup/cleanup, vendors, parking, noise acknowledgement
  inputs                Json // full calculator input snapshot
  ruleVersion           String // hash of rates/rules/tax profile used
  taxProfileId          String?     @db.Uuid
  policySnapshot        Json
  subtotalPaise         Int
  discountPaise         Int
  taxPaise              Int
  totalPaise            Int
  validUntil            DateTime
  acceptedAt            DateTime?
  createdByMembershipId String?     @db.Uuid

  createdAt  DateTime    @default(now())
  updatedAt  DateTime    @updatedAt
  quoteLines QuoteLine[] @relation("QuoteLine_quote")
  booking    Booking?    @relation("Booking_quote")

  @@unique([propertyId, id])
  @@unique([quoteGroupId, version])
}

model QuoteLine {
  id             String        @id @default(uuid()) @db.Uuid
  organizationId String        @db.Uuid
  propertyId     String        @db.Uuid
  property       Property      @relation("QuoteLine_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  quoteId        String        @db.Uuid
  quote          Quote         @relation("QuoteLine_quote", fields: [propertyId, quoteId], references: [propertyId, id], onDelete: Cascade)
  kind           QuoteLineKind
  productId      String?       @db.Uuid
  product        Product?      @relation("QuoteLine_product", fields: [propertyId, productId], references: [propertyId, id], onDelete: Restrict)
  ratePlanId     String?       @db.Uuid
  ratePlan       RatePlan?     @relation("QuoteLine_ratePlan", fields: [propertyId, ratePlanId], references: [propertyId, id], onDelete: Restrict)
  addOnId        String?       @db.Uuid
  addOn          AddOn?        @relation("QuoteLine_addOn", fields: [propertyId, addOnId], references: [propertyId, id], onDelete: Restrict)
  serviceDate    DateTime?     @db.Date
  description    String
  quantity       Decimal       @db.Decimal(10, 2)
  unitPricePaise Int
  amountPaise    Int
  taxCategory    TaxCategory?
  taxRateBp      Int           @default(0)
  taxPaise       Int           @default(0)
  explanation    Json? // price explanation (season, rule, discount)
  sortOrder      Int           @default(0)
  createdAt      DateTime      @default(now())
  updatedAt      DateTime      @updatedAt

  @@index([propertyId])
}

// ───────────────────────────── CRM ─────────────────────────────

model Contact {
  id                String       @id @default(uuid()) @db.Uuid
  organizationId    String       @db.Uuid
  organization      Organization @relation("Contact_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  firstName         String
  lastName          String?
  phoneE164         String?
  email             String?      @db.Citext
  language          String       @default("en")
  city              String?
  country           String       @default("IN")
  isForeignNational Boolean      @default(false)
  birthday          DateTime?    @db.Date
  anniversary       DateTime?    @db.Date
  companyName       String?
  gstin             String?
  tags              String[]
  source            Channel?
  importBatchId     String?      @db.Uuid
  originalRef       String?
  mergedIntoId      String?      @db.Uuid
  mergedInto        Contact?     @relation("Contact_mergedInto", fields: [organizationId, mergedIntoId], references: [organizationId, id], onDelete: Restrict)
  isBlocked         Boolean      @default(false)
  blockedReason     String?
  deletedAt         DateTime? // DPDP deletion (legal-retention exceptions apply)

  createdAt       DateTime         @default(now())
  updatedAt       DateTime         @updatedAt
  quotes          Quote[]          @relation("Quote_contact")
  mergedFrom      Contact[]        @relation("Contact_mergedInto")
  contactConsents ContactConsent[] @relation("ContactConsent_contact")
  contactNotes    ContactNote[]    @relation("ContactNote_contact")
  enquiries       Enquiry[]        @relation("Enquiry_contact")
  messages        Message[]        @relation("Message_contact")
  guestSessions   GuestSession[]   @relation("GuestSession_contact")
  dataRequests    DataRequest[]    @relation("DataRequest_contact")
  bookings        Booking[]        @relation("Booking_contact")
  receipts        Receipt[]        @relation("Receipt_contact")

  @@unique([organizationId, id])
  @@unique([organizationId, phoneE164])
  @@index([organizationId, email])
}

model ContactConsent {
  id             String         @id @default(uuid()) @db.Uuid
  organizationId String         @db.Uuid
  organization   Organization   @relation("ContactConsent_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  contactId      String         @db.Uuid
  contact        Contact        @relation("ContactConsent_contact", fields: [organizationId, contactId], references: [organizationId, id], onDelete: Cascade)
  purpose        ConsentPurpose
  state          ConsentState
  source         String // "booking_form", "import:<batch>", "whatsapp_optin"
  noticeVersion  String?
  capturedAt     DateTime

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([contactId, purpose])
  @@index([organizationId])
}

model ContactNote {
  id                 String       @id @default(uuid()) @db.Uuid
  organizationId     String       @db.Uuid
  organization       Organization @relation("ContactNote_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  contactId          String       @db.Uuid
  contact            Contact      @relation("ContactNote_contact", fields: [organizationId, contactId], references: [organizationId, id], onDelete: Cascade)
  bookingId          String?      @db.Uuid
  body               String
  isPinned           Boolean      @default(false)
  authorMembershipId String       @db.Uuid
  author             Membership   @relation("ContactNote_author", fields: [organizationId, authorMembershipId], references: [organizationId, id], onDelete: Restrict)
  createdAt          DateTime     @default(now())
  updatedAt          DateTime     @updatedAt

  @@index([organizationId])
}

model Enquiry {
  id                   String        @id @default(uuid()) @db.Uuid
  organizationId       String        @db.Uuid
  organization         Organization  @relation("Enquiry_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  propertyId           String?       @db.Uuid
  contactId            String?       @db.Uuid
  contact              Contact?      @relation("Enquiry_contact", fields: [organizationId, contactId], references: [organizationId, id], onDelete: Restrict)
  channel              Channel
  name                 String
  phoneE164            String?
  email                String?       @db.Citext
  productInterest      String?
  adults               Int?
  childAges            Int[]
  budgetPaise          Int?
  message              String?
  status               EnquiryStatus @default(NEW)
  lostReason           String?
  assigneeMembershipId String?       @db.Uuid
  assignee             Membership?   @relation("Enquiry_assignee", fields: [organizationId, assigneeMembershipId], references: [organizationId, id], onDelete: Restrict)
  nextFollowUpAt       DateTime?
  importBatchId        String?       @db.Uuid
  originalRef          String?
  utm                  Json?

  createdAt    DateTime      @default(now())
  updatedAt    DateTime      @updatedAt
  quotes       Quote[]       @relation("Quote_enquiry")
  enquiryDates EnquiryDate[] @relation("EnquiryDate_enquiry")
  messages     Message[]     @relation("Message_enquiry")
  bookings     Booking[]     @relation("Booking_enquiry")

  @@unique([organizationId, id])
  @@index([organizationId, status, nextFollowUpAt])
}

// Date-interest board (DASH-02 / F-S02).

model EnquiryDate {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  organization   Organization @relation("EnquiryDate_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  enquiryId      String       @db.Uuid
  enquiry        Enquiry      @relation("EnquiryDate_enquiry", fields: [organizationId, enquiryId], references: [organizationId, id], onDelete: Cascade)
  startDate      DateTime     @db.Date
  endDate        DateTime     @db.Date
  isPrimary      Boolean      @default(true)

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([organizationId, startDate, endDate])
}

model Message {
  id                 String              @id @default(uuid()) @db.Uuid
  organizationId     String              @db.Uuid
  organization       Organization        @relation("Message_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  propertyId         String?             @db.Uuid
  contactId          String?             @db.Uuid
  contact            Contact?            @relation("Message_contact", fields: [organizationId, contactId], references: [organizationId, id], onDelete: Restrict)
  enquiryId          String?             @db.Uuid
  enquiry            Enquiry?            @relation("Message_enquiry", fields: [organizationId, enquiryId], references: [organizationId, id], onDelete: Restrict)
  bookingId          String?             @db.Uuid
  channel            NotificationChannel
  direction          MessageDirection
  templateKey        String?
  templateVersion    Int?
  body               String
  attachments        Json?
  state              MessageState        @default(DRAFTED)
  provider           String?
  providerMessageId  String?
  attempts           Int                 @default(0)
  error              String?
  sentByMembershipId String?             @db.Uuid

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([organizationId, provider, providerMessageId])
  @@index([organizationId, contactId, createdAt])
  @@index([organizationId, bookingId])
}

model ImportBatch {
  id                     String       @id @default(uuid()) @db.Uuid
  organizationId         String       @db.Uuid
  organization           Organization @relation("ImportBatch_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  kind                   ImportKind
  fileName               String
  fileSha256             String
  status                 ImportStatus @default(STAGED)
  mapping                Json?
  totalRows              Int          @default(0)
  validRows              Int          @default(0)
  importedRows           Int          @default(0)
  duplicateRows          Int          @default(0)
  failedRows             Int          @default(0)
  approvedByMembershipId String?      @db.Uuid

  createdAt  DateTime    @default(now())
  updatedAt  DateTime    @updatedAt
  importRows ImportRow[] @relation("ImportRow_batch")

  @@unique([organizationId, id])
  @@unique([organizationId, fileSha256, kind])
}

model ImportRow {
  id              String          @id @default(uuid()) @db.Uuid
  organizationId  String          @db.Uuid
  organization    Organization    @relation("ImportRow_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  batchId         String          @db.Uuid
  batch           ImportBatch     @relation("ImportRow_batch", fields: [organizationId, batchId], references: [organizationId, id], onDelete: Cascade)
  rowNumber       Int
  raw             Json
  normalised      Json?
  status          ImportRowStatus
  errors          String[]
  duplicateOfId   String?         @db.Uuid
  createdEntityId String?         @db.Uuid

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([batchId, rowNumber])
  @@index([organizationId])
}

model GuestSession {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  organization   Organization @relation("GuestSession_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  contactId      String       @db.Uuid
  contact        Contact      @relation("GuestSession_contact", fields: [organizationId, contactId], references: [organizationId, id], onDelete: Cascade)
  bookingId      String?      @db.Uuid // scoped link for one booking
  tokenHash      String       @unique
  expiresAt      DateTime
  revokedAt      DateTime?
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt

  @@index([organizationId])
}

model OtpChallenge {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  organization   Organization @relation("OtpChallenge_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  destination    String
  codeHash       String
  purpose        String
  attempts       Int          @default(0)
  expiresAt      DateTime
  consumedAt     DateTime?

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([organizationId, destination, createdAt])
}

model DataRequest {
  id                     String          @id @default(uuid()) @db.Uuid
  organizationId         String          @db.Uuid
  organization           Organization    @relation("DataRequest_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  contactId              String          @db.Uuid
  contact                Contact         @relation("DataRequest_contact", fields: [organizationId, contactId], references: [organizationId, id], onDelete: Restrict)
  kind                   DataRequestKind
  status                 RequestStatus   @default(PENDING)
  verifiedAt             DateTime?
  reviewedByMembershipId String?         @db.Uuid
  completedAt            DateTime?
  retentionExceptions    String[]
  createdAt              DateTime        @default(now())
  updatedAt              DateTime        @updatedAt

  @@index([organizationId])
}

// ─────────────────────────── BOOKINGS ───────────────────────────

model Booking {
  id                    String        @id @default(uuid()) @db.Uuid
  organizationId        String        @db.Uuid
  propertyId            String        @db.Uuid
  property              Property      @relation("Booking_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  code                  String
  contactId             String        @db.Uuid
  contact               Contact       @relation("Booking_contact", fields: [organizationId, contactId], references: [organizationId, id], onDelete: Restrict)
  enquiryId             String?       @db.Uuid
  enquiry               Enquiry?      @relation("Booking_enquiry", fields: [organizationId, enquiryId], references: [organizationId, id], onDelete: Restrict)
  quoteId               String?       @db.Uuid
  quote                 Quote?        @relation("Booking_quote", fields: [propertyId, quoteId], references: [propertyId, id], onDelete: Restrict)
  kind                  ProductKind
  status                BookingStatus
  paymentState          PaymentState  @default(UNPAID)
  source                BookingSource
  channel               ChannelKind   @default(DIRECT)
  channelRef            String?
  startAt               DateTime      @db.Timestamptz(6) // planned arrival / event start
  endAt                 DateTime      @db.Timestamptz(6) // planned departure / event end
  checkInDate           DateTime      @db.Date
  checkOutDate          DateTime      @db.Date
  adults                Int
  childAges             Int[]
  holdExpiresAt         DateTime?
  holdReason            String?
  policySnapshot        Json // cancellation, no-show, early departure, ID, house rules versions
  taxProfileId          String?       @db.Uuid
  arrivalEta            String?
  specialRequests       String?
  confirmedAt           DateTime?
  checkedInAt           DateTime?
  checkedOutAt          DateTime?
  actualDepartureAt     DateTime?
  closedAt              DateTime?
  cancelledAt           DateTime?
  cancelReason          String?
  noShowAt              DateTime?
  createdByMembershipId String?       @db.Uuid
  version               Int           @default(0)

  createdAt              DateTime               @default(now())
  updatedAt              DateTime               @updatedAt
  channelReservation     ChannelReservation?    @relation("ChannelReservation_booking")
  couponRedemptions      CouponRedemption[]     @relation("CouponRedemption_booking")
  bookingProducts        BookingProduct[]       @relation("BookingProduct_booking")
  bookingGuests          BookingGuest[]         @relation("BookingGuest_booking")
  bookingStatusHistories BookingStatusHistory[] @relation("BookingStatusHistory_booking")
  folios                 Folio[]                @relation("Folio_booking")
  serviceRequests        ServiceRequest[]       @relation("ServiceRequest_booking")
  paymentIntents         PaymentIntent[]        @relation("PaymentIntent_booking")
  receiptAllocations     ReceiptAllocation[]    @relation("ReceiptAllocation_booking")
  refunds                Refund[]               @relation("Refund_booking")
  invoices               Invoice[]              @relation("Invoice_booking")
  tasks                  Task[]                 @relation("Task_booking")
  mealServices           MealService[]          @relation("MealService_booking")
  kitchenOrders          KitchenOrder[]         @relation("KitchenOrder_booking")
  reviewInvite           ReviewInvite?          @relation("ReviewInvite_booking")
  review                 Review?                @relation("Review_booking")

  @@unique([propertyId, id])
  @@unique([propertyId, quoteId])
  @@unique([propertyId, code])
  @@index([propertyId, status, startAt])
  @@index([propertyId, startAt, endAt])
  @@index([organizationId, contactId])
}

// One sold product inside a booking (claims its units via ResourceClaim).

model BookingProduct {
  id             String          @id @default(uuid()) @db.Uuid
  organizationId String          @db.Uuid
  propertyId     String          @db.Uuid
  property       Property        @relation("BookingProduct_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  bookingId      String          @db.Uuid
  booking        Booking         @relation("BookingProduct_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Cascade)
  productId      String          @db.Uuid
  product        Product         @relation("BookingProduct_product", fields: [propertyId, productId], references: [propertyId, id], onDelete: Restrict)
  ratePlanId     String          @db.Uuid
  ratePlan       RatePlan        @relation("BookingProduct_ratePlan", fields: [propertyId, ratePlanId], references: [propertyId, id], onDelete: Restrict)
  adults         Int
  childAges      Int[]
  createdAt      DateTime        @default(now())
  updatedAt      DateTime        @updatedAt
  resourceClaims ResourceClaim[] @relation("ResourceClaim_bookingProduct")

  @@unique([propertyId, id])
}

model BookingGuest {
  id                  String               @id @default(uuid()) @db.Uuid
  organizationId      String               @db.Uuid
  propertyId          String               @db.Uuid
  property            Property             @relation("BookingGuest_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  bookingId           String               @db.Uuid
  booking             Booking              @relation("BookingGuest_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Cascade)
  fullName            String
  age                 Int?
  isPrimary           Boolean              @default(false)
  isForeignNational   Boolean              @default(false) // E2 tag
  nationality         String?
  diet                DietType?
  allergyNotes        String?
  createdAt           DateTime             @default(now())
  updatedAt           DateTime             @updatedAt
  guestIdDocuments    GuestIdDocument[]    @relation("GuestIdDocument_bookingGuest")
  foreignGuestReports ForeignGuestReport[] @relation("ForeignGuestReport_bookingGuest")

  @@unique([propertyId, id])
}

// ID images: private bucket, encrypted, signed links, auto-deleted (E1: 120 days).

model GuestIdDocument {
  id                     String       @id @default(uuid()) @db.Uuid
  organizationId         String       @db.Uuid
  propertyId             String       @db.Uuid
  property               Property     @relation("GuestIdDocument_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  bookingGuestId         String       @db.Uuid
  bookingGuest           BookingGuest @relation("GuestIdDocument_bookingGuest", fields: [propertyId, bookingGuestId], references: [propertyId, id], onDelete: Cascade)
  idType                 IdType
  idLast4                String?
  mediaId                String?      @db.Uuid
  media                  MediaAsset?  @relation("GuestIdDocument_media", fields: [propertyId, mediaId], references: [propertyId, id], onDelete: Restrict)
  policyVersion          Int
  capturedByMembershipId String       @db.Uuid
  verifiedByMembershipId String?      @db.Uuid
  deleteDueAt            DateTime
  deletedAt              DateTime?
  deletionProof          String? // job id + hash, never the image
  createdAt              DateTime     @default(now())
  updatedAt              DateTime     @updatedAt

  @@index([propertyId])
}

// Statutory foreign-guest reporting task (Form III / "Form C"), if confirmed.

model ForeignGuestReport {
  id                  String       @id @default(uuid()) @db.Uuid
  organizationId      String       @db.Uuid
  propertyId          String       @db.Uuid
  property            Property     @relation("ForeignGuestReport_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  bookingGuestId      String       @db.Uuid
  bookingGuest        BookingGuest @relation("ForeignGuestReport_bookingGuest", fields: [propertyId, bookingGuestId], references: [propertyId, id], onDelete: Restrict)
  arrivalDueAt        DateTime
  arrivalFiledAt      DateTime?
  arrivalRef          String?
  departureDueAt      DateTime?
  departureFiledAt    DateTime?
  departureRef        String?
  filedByMembershipId String?      @db.Uuid
  createdAt           DateTime     @default(now())
  updatedAt           DateTime     @updatedAt

  @@index([propertyId])
}

model BookingStatusHistory {
  id                String         @id @default(uuid()) @db.Uuid
  organizationId    String         @db.Uuid
  propertyId        String         @db.Uuid
  property          Property       @relation("BookingStatusHistory_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  bookingId         String         @db.Uuid
  booking           Booking        @relation("BookingStatusHistory_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Cascade)
  fromStatus        BookingStatus?
  toStatus          BookingStatus
  trigger           String
  reason            String?
  actorMembershipId String?        @db.Uuid
  createdAt         DateTime       @default(now())
  updatedAt         DateTime       @updatedAt

  @@index([propertyId])
}

model Folio {
  id             String    @id @default(uuid()) @db.Uuid
  organizationId String    @db.Uuid
  propertyId     String    @db.Uuid
  property       Property  @relation("Folio_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  bookingId      String    @db.Uuid
  booking        Booking   @relation("Folio_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Restrict)
  kind           FolioKind
  isClosed       Boolean   @default(false)
  closedAt       DateTime?

  createdAt          DateTime            @default(now())
  updatedAt          DateTime            @updatedAt
  folioLines         FolioLine[]         @relation("FolioLine_folio")
  receiptAllocations ReceiptAllocation[] @relation("ReceiptAllocation_folio")

  @@unique([propertyId, id])
  @@unique([bookingId, kind])
}

// Append-only; corrections are void + new line.

model FolioLine {
  id                     String        @id @default(uuid()) @db.Uuid
  organizationId         String        @db.Uuid
  propertyId             String        @db.Uuid
  property               Property      @relation("FolioLine_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  folioId                String        @db.Uuid
  folio                  Folio         @relation("FolioLine_folio", fields: [propertyId, folioId], references: [propertyId, id], onDelete: Restrict)
  kind                   FolioLineKind
  serviceDate            DateTime      @db.Date
  description            String
  quantity               Decimal       @db.Decimal(10, 2)
  unitPricePaise         Int
  amountPaise            Int
  taxCategory            TaxCategory?
  taxRateBp              Int           @default(0)
  taxPaise               Int           @default(0)
  sourceType             String? // "quote_line" | "kitchen_order" | "addon" | "manual"
  sourceId               String?       @db.Uuid
  approvedByMembershipId String?       @db.Uuid
  voidedAt               DateTime?
  voidReason             String?
  replacesLineId         String?       @db.Uuid

  createdAt    DateTime      @default(now())
  updatedAt    DateTime      @updatedAt
  invoiceLines InvoiceLine[] @relation("InvoiceLine_folioLine")

  @@unique([propertyId, id])
  @@unique([propertyId, sourceType, sourceId])
  @@index([folioId])
}

model ServiceRequest {
  id                    String             @id @default(uuid()) @db.Uuid
  organizationId        String             @db.Uuid
  propertyId            String             @db.Uuid
  property              Property           @relation("ServiceRequest_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  bookingId             String             @db.Uuid
  booking               Booking            @relation("ServiceRequest_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Restrict)
  kind                  ServiceRequestKind
  description           String
  unitId                String?            @db.Uuid
  taskId                String?            @db.Uuid
  task                  Task?              @relation("ServiceRequest_task", fields: [propertyId, taskId], references: [propertyId, id], onDelete: Restrict)
  resolution            String?
  resolvedAt            DateTime?
  createdByMembershipId String?            @db.Uuid
  createdAt             DateTime           @default(now())
  updatedAt             DateTime           @updatedAt

  @@index([propertyId])
}

// ─────────────────────── RECEIPTS & PAYMENTS ───────────────────────

model PaymentProviderAccount {
  id              String          @id @default(uuid()) @db.Uuid
  organizationId  String          @db.Uuid
  organization    Organization    @relation("PaymentProviderAccount_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  legalEntityId   String          @db.Uuid
  legalEntity     LegalEntity     @relation("PaymentProviderAccount_legalEntity", fields: [organizationId, legalEntityId], references: [organizationId, id], onDelete: Restrict)
  provider        PaymentProvider
  merchantId      String
  credentialsRef  String
  mode            String // "test" | "live"
  ledgerAccountId String          @db.Uuid // its clearing account
  ledgerAccount   LedgerAccount   @relation("PaymentProviderAccount_ledgerAccount", fields: [organizationId, ledgerAccountId], references: [organizationId, id], onDelete: Restrict)
  isActive        Boolean         @default(true)

  createdAt      DateTime        @default(now())
  updatedAt      DateTime        @updatedAt
  paymentIntents PaymentIntent[] @relation("PaymentIntent_providerAccount")
  settlements    Settlement[]    @relation("Settlement_providerAccount")

  @@unique([organizationId, id])
  @@unique([provider, merchantId])
}

model PaymentIntent {
  id                String                 @id @default(uuid()) @db.Uuid
  organizationId    String                 @db.Uuid
  propertyId        String                 @db.Uuid
  property          Property               @relation("PaymentIntent_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  bookingId         String                 @db.Uuid
  booking           Booking                @relation("PaymentIntent_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Restrict)
  providerAccountId String                 @db.Uuid
  providerAccount   PaymentProviderAccount @relation("PaymentIntent_providerAccount", fields: [organizationId, providerAccountId], references: [organizationId, id], onDelete: Restrict)
  amountPaise       Int
  currency          String                 @default("INR")
  purpose           ReceiptPurpose
  providerOrderId   String
  status            IntentStatus           @default(CREATED)
  expiresAt         DateTime?
  lastCheckedAt     DateTime?

  createdAt DateTime  @default(now())
  updatedAt DateTime  @updatedAt
  receipts  Receipt[] @relation("Receipt_intent")

  @@unique([propertyId, id])
  @@unique([providerAccountId, providerOrderId])
}

// Money in. Verified receipts post to the ledger exactly once.

model Receipt {
  id                     String         @id @default(uuid()) @db.Uuid
  organizationId         String         @db.Uuid
  propertyId             String         @db.Uuid
  property               Property       @relation("Receipt_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  legalEntityId          String         @db.Uuid
  legalEntity            LegalEntity    @relation("Receipt_legalEntity", fields: [organizationId, legalEntityId], references: [organizationId, id], onDelete: Restrict)
  contactId              String?        @db.Uuid
  contact                Contact?       @relation("Receipt_contact", fields: [organizationId, contactId], references: [organizationId, id], onDelete: Restrict)
  method                 ReceiptMethod
  purpose                ReceiptPurpose
  status                 ReceiptStatus  @default(PENDING_VERIFICATION)
  amountPaise            Int
  currency               String         @default("INR")
  receivedAt             DateTime
  intentId               String?        @db.Uuid
  intent                 PaymentIntent? @relation("Receipt_intent", fields: [propertyId, intentId], references: [propertyId, id], onDelete: Restrict)
  providerTxnId          String?
  payerReference         String? // UTR / UPI ref / cheque no
  depositAccountId       String         @db.Uuid // cash custodian / bank / clearing
  depositAccount         LedgerAccount  @relation("Receipt_depositAccount", fields: [organizationId, depositAccountId], references: [organizationId, id], onDelete: Restrict)
  attachmentId           String?        @db.Uuid
  attachment             MediaAsset?    @relation("Receipt_attachment", fields: [propertyId, attachmentId], references: [propertyId, id], onDelete: Restrict)
  receiptNumber          String?
  enteredByMembershipId  String?        @db.Uuid
  enteredBy              Membership?    @relation("Receipt_enteredBy", fields: [organizationId, enteredByMembershipId], references: [organizationId, id], onDelete: Restrict)
  verifiedByMembershipId String?        @db.Uuid
  verifiedBy             Membership?    @relation("Receipt_verifiedBy", fields: [organizationId, verifiedByMembershipId], references: [organizationId, id], onDelete: Restrict)
  verifiedAt             DateTime?
  possibleDuplicateOfId  String?        @db.Uuid
  journalEntryId         String?        @db.Uuid
  journalEntry           JournalEntry?  @relation("Receipt_journalEntry", fields: [organizationId, journalEntryId], references: [organizationId, id], onDelete: Restrict)

  createdAt           DateTime             @default(now())
  updatedAt           DateTime             @updatedAt
  receiptAllocations  ReceiptAllocation[]  @relation("ReceiptAllocation_receipt")
  refunds             Refund[]             @relation("Refund_receipt")
  invoiceReceiptLinks InvoiceReceiptLink[] @relation("InvoiceReceiptLink_receipt")

  @@unique([propertyId, id])
  @@unique([intentId, providerTxnId])
  @@unique([legalEntityId, receiptNumber])
  @@index([propertyId, receivedAt])
}

model ReceiptAllocation {
  id                 String   @id @default(uuid()) @db.Uuid
  organizationId     String   @db.Uuid
  propertyId         String   @db.Uuid
  property           Property @relation("ReceiptAllocation_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  receiptId          String   @db.Uuid
  receipt            Receipt  @relation("ReceiptAllocation_receipt", fields: [propertyId, receiptId], references: [propertyId, id], onDelete: Restrict)
  bookingId          String   @db.Uuid
  booking            Booking  @relation("ReceiptAllocation_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Restrict)
  folioId            String?  @db.Uuid
  folio              Folio?   @relation("ReceiptAllocation_folio", fields: [propertyId, folioId], references: [propertyId, id], onDelete: Restrict)
  amountPaise        Int
  taxableAmountPaise Int // split from the accepted quote/folio
  taxPaise           Int
  createdAt          DateTime @default(now())
  updatedAt          DateTime @updatedAt

  @@index([propertyId])
}

model Refund {
  id                     String        @id @default(uuid()) @db.Uuid
  organizationId         String        @db.Uuid
  propertyId             String        @db.Uuid
  property               Property      @relation("Refund_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  receiptId              String        @db.Uuid
  receipt                Receipt       @relation("Refund_receipt", fields: [propertyId, receiptId], references: [propertyId, id], onDelete: Restrict)
  bookingId              String        @db.Uuid
  booking                Booking       @relation("Refund_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Restrict)
  status                 RefundStatus  @default(REQUESTED)
  amountPaise            Int
  calculation            Json // policy version, tiers, breakdown
  reason                 String
  destination            String // must match original method unless approved otherwise
  approvedByMembershipId String?       @db.Uuid
  approvedBy             Membership?   @relation("Refund_approvedBy", fields: [organizationId, approvedByMembershipId], references: [organizationId, id], onDelete: Restrict)
  providerRefundId       String?
  submissionKey          String        @unique // idempotent submission
  paidFromAccountId      String        @db.Uuid
  paidFromAccount        LedgerAccount @relation("Refund_paidFromAccount", fields: [organizationId, paidFromAccountId], references: [organizationId, id], onDelete: Restrict)
  succeededAt            DateTime?
  journalEntryId         String?       @db.Uuid
  journalEntry           JournalEntry? @relation("Refund_journalEntry", fields: [organizationId, journalEntryId], references: [organizationId, id], onDelete: Restrict)
  createdAt              DateTime      @default(now())
  updatedAt              DateTime      @updatedAt

  @@index([propertyId])
}

model Settlement {
  id                String                  @id @default(uuid()) @db.Uuid
  organizationId    String                  @db.Uuid
  organization      Organization            @relation("Settlement_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  kind              SettlementKind
  providerAccountId String?                 @db.Uuid
  providerAccount   PaymentProviderAccount? @relation("Settlement_providerAccount", fields: [organizationId, providerAccountId], references: [organizationId, id], onDelete: Restrict)
  channel           ChannelKind?
  externalRef       String
  bankAccountId     String                  @db.Uuid
  bankAccount       LedgerAccount           @relation("Settlement_bankAccount", fields: [organizationId, bankAccountId], references: [organizationId, id], onDelete: Restrict)
  grossPaise        Int
  refundsPaise      Int                     @default(0)
  feesPaise         Int                     @default(0)
  feeTaxPaise       Int                     @default(0)
  withholdingPaise  Int                     @default(0)
  expectedNetPaise  Int
  bankCreditPaise   Int?
  settledAt         DateTime?
  status            SettlementStatus        @default(EXPECTED)
  journalEntryId    String?                 @db.Uuid
  journalEntry      JournalEntry?           @relation("Settlement_journalEntry", fields: [organizationId, journalEntryId], references: [organizationId, id], onDelete: Restrict)

  createdAt       DateTime         @default(now())
  updatedAt       DateTime         @updatedAt
  settlementLines SettlementLine[] @relation("SettlementLine_settlement")

  @@unique([organizationId, id])
  @@unique([organizationId, kind, externalRef])
}

model SettlementLine {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  organization   Organization @relation("SettlementLine_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  settlementId   String       @db.Uuid
  settlement     Settlement   @relation("SettlementLine_settlement", fields: [organizationId, settlementId], references: [organizationId, id], onDelete: Cascade)
  receiptId      String?      @db.Uuid
  refundId       String?      @db.Uuid
  bookingCode    String?
  amountPaise    Int
  feePaise       Int          @default(0)
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt

  @@index([organizationId])
}

// ─────────────────────────── INVOICES ───────────────────────────

model Invoice {
  id                   String        @id @default(uuid()) @db.Uuid
  organizationId       String        @db.Uuid
  propertyId           String        @db.Uuid
  property             Property      @relation("Invoice_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  legalEntityId        String        @db.Uuid
  legalEntity          LegalEntity   @relation("Invoice_legalEntity", fields: [organizationId, legalEntityId], references: [organizationId, id], onDelete: Restrict)
  bookingId            String        @db.Uuid
  booking              Booking       @relation("Invoice_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Restrict)
  kind                 InvoiceKind
  status               InvoiceStatus @default(DRAFT)
  series               String // "INV/2026-27"
  number               String? // assigned at issue only
  fiscalYear           String
  issuedAt             DateTime?
  sellerSnapshot       Json // entity name, GSTIN, address at issue
  buyerName            String
  buyerGstin           String?
  buyerAddress         String?
  placeOfSupply        String
  taxProfileId         String?       @db.Uuid
  subtotalPaise        Int
  cgstPaise            Int           @default(0)
  sgstPaise            Int           @default(0)
  igstPaise            Int           @default(0)
  totalPaise           Int
  advancesAppliedPaise Int           @default(0)
  originalInvoiceId    String?       @db.Uuid
  originalInvoice      Invoice?      @relation("Invoice_originalInvoice", fields: [propertyId, originalInvoiceId], references: [propertyId, id], onDelete: Restrict)
  voidReason           String?
  pdfStorageKey        String?

  createdAt           DateTime             @default(now())
  updatedAt           DateTime             @updatedAt
  creditNotes         Invoice[]            @relation("Invoice_originalInvoice")
  invoiceLines        InvoiceLine[]        @relation("InvoiceLine_invoice")
  invoiceReceiptLinks InvoiceReceiptLink[] @relation("InvoiceReceiptLink_invoice")

  @@unique([propertyId, id])
  @@unique([legalEntityId, kind, series, number])
}

model InvoiceLine {
  id                String     @id @default(uuid()) @db.Uuid
  organizationId    String     @db.Uuid
  propertyId        String     @db.Uuid
  property          Property   @relation("InvoiceLine_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  invoiceId         String     @db.Uuid
  invoice           Invoice    @relation("InvoiceLine_invoice", fields: [propertyId, invoiceId], references: [propertyId, id], onDelete: Cascade)
  folioLineId       String?    @db.Uuid
  folioLine         FolioLine? @relation("InvoiceLine_folioLine", fields: [propertyId, folioLineId], references: [propertyId, id], onDelete: Restrict)
  description       String
  sacCode           String?
  quantity          Decimal    @db.Decimal(10, 2)
  unitPricePaise    Int
  taxableValuePaise Int
  taxRateBp         Int
  taxPaise          Int
  totalPaise        Int
  createdAt         DateTime   @default(now())
  updatedAt         DateTime   @updatedAt

  @@index([propertyId])
}

model InvoiceReceiptLink {
  id             String   @id @default(uuid()) @db.Uuid
  organizationId String   @db.Uuid
  propertyId     String   @db.Uuid
  property       Property @relation("InvoiceReceiptLink_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  invoiceId      String   @db.Uuid
  invoice        Invoice  @relation("InvoiceReceiptLink_invoice", fields: [propertyId, invoiceId], references: [propertyId, id], onDelete: Restrict)
  receiptId      String   @db.Uuid
  receipt        Receipt  @relation("InvoiceReceiptLink_receipt", fields: [propertyId, receiptId], references: [propertyId, id], onDelete: Restrict)
  amountPaise    Int

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([invoiceId, receiptId])
  @@index([propertyId])
}

// ──────────────────────── NOTIFICATIONS ────────────────────────

model NotificationTemplate {
  id                   String              @id @default(uuid()) @db.Uuid
  organizationId       String              @db.Uuid
  organization         Organization        @relation("NotificationTemplate_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  key                  String // "booking.confirmed.guest"
  channel              NotificationChannel
  locale               String              @default("en")
  version              Int
  subject              String?
  body                 String
  providerTemplateName String? // approved WhatsApp template
  providerApproval     String? // "pending" | "approved" | "rejected"
  isActive             Boolean             @default(false)

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([organizationId, key, channel, locale, version])
}

model AutomationRule {
  id             String          @id @default(uuid()) @db.Uuid
  organizationId String          @db.Uuid
  organization   Organization    @relation("AutomationRule_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  propertyId     String?         @db.Uuid
  event          String // "booking.confirmed"
  templateKey    String
  audience       String // "guest" | "admin" | "manager" | role key
  delayMinutes   Int             @default(0)
  conditions     Json?
  consentBasis   ConsentPurpose?
  suppressWhen   String[] // ["booking.cancelled"]
  quietHours     String? // "21:00-08:00"
  isPaused       Boolean         @default(false)
  createdAt      DateTime        @default(now())
  updatedAt      DateTime        @updatedAt
  notifications  Notification[]  @relation("Notification_rule")

  @@unique([organizationId, id])
}

// Transactional outbox, written in the same transaction as the change.

model Notification {
  id               String              @id @default(uuid()) @db.Uuid
  organizationId   String              @db.Uuid
  organization     Organization        @relation("Notification_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  propertyId       String?             @db.Uuid
  event            String
  ruleId           String?             @db.Uuid
  rule             AutomationRule?     @relation("Notification_rule", fields: [organizationId, ruleId], references: [organizationId, id], onDelete: Restrict)
  channel          NotificationChannel
  recipient        String
  contactId        String?             @db.Uuid
  bookingId        String?             @db.Uuid
  membershipId     String?             @db.Uuid
  payload          Json
  dedupeKey        String
  state            MessageState        @default(QUEUED)
  scheduledFor     DateTime            @default(now())
  attempts         Int                 @default(0)
  sentAt           DateTime?
  messageId        String?             @db.Uuid
  suppressedReason String?
  error            String?

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([organizationId, dedupeKey])
  @@index([state, scheduledFor])
}

model DigestRun {
  id             String    @id @default(uuid()) @db.Uuid
  organizationId String    @db.Uuid
  propertyId     String    @db.Uuid
  property       Property  @relation("DigestRun_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  digestDate     DateTime  @db.Date
  cutoffAt       DateTime
  status         JobStatus @default(QUEUED)
  summary        Json?
  missingData    Json? // counters that prevent false confidence
  sentTo         String[]

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([propertyId, digestDate])
}

// ─────────────────── TASKS, HOUSEKEEPING & EVIDENCE ───────────────────

model TaskTemplate {
  id                   String             @id @default(uuid()) @db.Uuid
  organizationId       String             @db.Uuid
  propertyId           String             @db.Uuid
  property             Property           @relation("TaskTemplate_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  name                 String
  kind                 TaskKind
  unitId               String?            @db.Uuid
  unit                 Unit?              @relation("TaskTemplate_unit", fields: [propertyId, unitId], references: [propertyId, id], onDelete: Restrict)
  assetId              String?            @db.Uuid
  asset                Asset?             @relation("TaskTemplate_asset", fields: [propertyId, assetId], references: [propertyId, id], onDelete: Restrict)
  recurrence           String? // RFC 5545 RRULE: daily/weekly/monthly/quarterly/semi-annual/yearly
  trigger              String? // "booking.checkout", "booking.stayover" — booking-triggered
  plannedMinutes       Int?
  roleId               String?            @db.Uuid
  role                 Role?              @relation("TaskTemplate_role", fields: [organizationId, roleId], references: [organizationId, id], onDelete: Restrict)
  verifierRoleId       String?            @db.Uuid
  priority             Priority           @default(NORMAL)
  dueTime              String?
  escalateAfterMinutes Int?
  evidenceRequired     Boolean            @default(true)
  minPhotos            Int                @default(1)
  dependsOnTemplateId  String?            @db.Uuid
  isActive             Boolean            @default(true)
  createdAt            DateTime           @default(now())
  updatedAt            DateTime           @updatedAt
  checklistVersions    ChecklistVersion[] @relation("ChecklistVersion_template")
  tasks                Task[]             @relation("Task_template")

  @@unique([propertyId, id])
}

model ChecklistVersion {
  id                     String       @id @default(uuid()) @db.Uuid
  organizationId         String       @db.Uuid
  propertyId             String       @db.Uuid
  property               Property     @relation("ChecklistVersion_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  templateId             String       @db.Uuid
  template               TaskTemplate @relation("ChecklistVersion_template", fields: [propertyId, templateId], references: [propertyId, id], onDelete: Cascade)
  version                Int
  items                  Json // [{key, label, requiresPhoto}]
  approvedByMembershipId String?      @db.Uuid

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  tasks     Task[]   @relation("Task_checklistVersion")

  @@unique([propertyId, id])
  @@unique([templateId, version])
}

model Task {
  id                   String            @id @default(uuid()) @db.Uuid
  organizationId       String            @db.Uuid
  propertyId           String            @db.Uuid
  property             Property          @relation("Task_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  templateId           String?           @db.Uuid
  template             TaskTemplate?     @relation("Task_template", fields: [propertyId, templateId], references: [propertyId, id], onDelete: Restrict)
  checklistVersionId   String?           @db.Uuid
  checklistVersion     ChecklistVersion? @relation("Task_checklistVersion", fields: [propertyId, checklistVersionId], references: [propertyId, id], onDelete: Restrict)
  kind                 TaskKind
  title                String
  state                TaskState         @default(SCHEDULED)
  priority             Priority          @default(NORMAL)
  unitId               String?           @db.Uuid
  unit                 Unit?             @relation("Task_unit", fields: [propertyId, unitId], references: [propertyId, id], onDelete: Restrict)
  bookingId            String?           @db.Uuid
  booking              Booking?          @relation("Task_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Restrict)
  assetId              String?           @db.Uuid
  asset                Asset?            @relation("Task_asset", fields: [propertyId, assetId], references: [propertyId, id], onDelete: Restrict)
  workOrderId          String?           @db.Uuid
  workOrder            WorkOrder?        @relation("Task_workOrder", fields: [propertyId, workOrderId], references: [propertyId, id], onDelete: Restrict)
  assigneeMembershipId String?           @db.Uuid
  assignee             Membership?       @relation("Task_assignee", fields: [organizationId, assigneeMembershipId], references: [organizationId, id], onDelete: Restrict)
  verifierMembershipId String?           @db.Uuid
  verifier             Membership?       @relation("Task_verifier", fields: [organizationId, verifierMembershipId], references: [organizationId, id], onDelete: Restrict)
  originalDueAt        DateTime
  dueAt                DateTime
  startedAt            DateTime?
  submittedAt          DateTime?
  approvedAt           DateTime?
  qaResult             String? // "pass" | "fail"
  checklistResult      Json?
  reopenCount          Int               @default(0)
  guestPresent         Boolean?
  doNotDisturb         Boolean           @default(false)
  occurrenceKey        String? // template + date, makes generation idempotent

  createdAt       DateTime         @default(now())
  updatedAt       DateTime         @updatedAt
  serviceRequests ServiceRequest[] @relation("ServiceRequest_task")
  taskEvidences   TaskEvidence[]   @relation("TaskEvidence_task")
  reviews         Review[]         @relation("Review_improvementTask")

  @@unique([propertyId, id])
  @@unique([propertyId, occurrenceKey])
  @@index([propertyId, state, dueAt])
}

model TaskEvidence {
  id                 String     @id @default(uuid()) @db.Uuid
  organizationId     String     @db.Uuid
  propertyId         String     @db.Uuid
  property           Property   @relation("TaskEvidence_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  taskId             String     @db.Uuid
  task               Task       @relation("TaskEvidence_task", fields: [propertyId, taskId], references: [propertyId, id], onDelete: Cascade)
  mediaId            String     @db.Uuid
  media              MediaAsset @relation("TaskEvidence_media", fields: [propertyId, mediaId], references: [propertyId, id], onDelete: Restrict)
  capturedAt         DateTime?
  uploadedAt         DateTime   @default(now())
  latitude           Decimal?   @db.Decimal(9, 6)
  longitude          Decimal?   @db.Decimal(9, 6)
  accuracyM          Int?
  isUnverified       Boolean    @default(false)
  duplicateOfMediaId String?    @db.Uuid
  note               String?
  createdAt          DateTime   @default(now())
  updatedAt          DateTime   @updatedAt

  @@index([propertyId])
}

// ─────────────────────── ASSETS & MAINTENANCE ───────────────────────

model Asset {
  id                String    @id @default(uuid()) @db.Uuid
  organizationId    String    @db.Uuid
  propertyId        String    @db.Uuid
  property          Property  @relation("Asset_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  code              String // printed as QR
  name              String
  category          String // "RO", "Generator", "Pump", "Furniture"
  location          String?
  unitId            String?   @db.Uuid
  unit              Unit?     @relation("Asset_unit", fields: [propertyId, unitId], references: [propertyId, id], onDelete: Restrict)
  make              String?
  model             String?
  serial            String?
  installDate       DateTime? @db.Date
  vendorId          String?   @db.Uuid
  vendor            Vendor?   @relation("Asset_vendor", fields: [organizationId, vendorId], references: [organizationId, id], onDelete: Restrict)
  purchaseCostPaise Int?
  purchaseRef       String?
  warrantyUntil     DateTime? @db.Date
  usefulLifeMonths  Int? // depreciation schedule (optional)
  isCapitalised     Boolean   @default(false)
  isActive          Boolean   @default(true)

  createdAt     DateTime       @default(now())
  updatedAt     DateTime       @updatedAt
  taskTemplates TaskTemplate[] @relation("TaskTemplate_asset")
  tasks         Task[]         @relation("Task_asset")
  amcContracts  AmcContract[]  @relation("AmcContract_asset")
  meterReadings MeterReading[] @relation("MeterReading_asset")
  workOrders    WorkOrder[]    @relation("WorkOrder_asset")

  @@unique([propertyId, id])
  @@unique([propertyId, code])
}

model AmcContract {
  id             String   @id @default(uuid()) @db.Uuid
  organizationId String   @db.Uuid
  propertyId     String   @db.Uuid
  property       Property @relation("AmcContract_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  assetId        String?  @db.Uuid
  asset          Asset?   @relation("AmcContract_asset", fields: [propertyId, assetId], references: [propertyId, id], onDelete: Restrict)
  vendorId       String   @db.Uuid
  vendor         Vendor   @relation("AmcContract_vendor", fields: [organizationId, vendorId], references: [organizationId, id], onDelete: Restrict)
  startDate      DateTime @db.Date
  endDate        DateTime @db.Date
  visitsPerYear  Int?
  costPaise      Int?
  terms          String?
  documentId     String?  @db.Uuid
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt

  @@index([propertyId])
}

model MeterReading {
  id                     String   @id @default(uuid()) @db.Uuid
  organizationId         String   @db.Uuid
  propertyId             String   @db.Uuid
  property               Property @relation("MeterReading_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  assetId                String   @db.Uuid
  asset                  Asset    @relation("MeterReading_asset", fields: [propertyId, assetId], references: [propertyId, id], onDelete: Restrict)
  value                  Decimal  @db.Decimal(14, 2)
  unitLabel              String // "hours", "litres"
  readAt                 DateTime
  recordedByMembershipId String   @db.Uuid
  createdAt              DateTime @default(now())
  updatedAt              DateTime @updatedAt

  @@index([propertyId])
}

model WorkOrder {
  id                     String           @id @default(uuid()) @db.Uuid
  organizationId         String           @db.Uuid
  propertyId             String           @db.Uuid
  property               Property         @relation("WorkOrder_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  title                  String
  description            String?
  state                  WorkOrderState   @default(REPORTED)
  priority               Priority
  isSafetyCritical       Boolean          @default(false)
  isPreventive           Boolean          @default(false)
  assetId                String?          @db.Uuid
  asset                  Asset?           @relation("WorkOrder_asset", fields: [propertyId, assetId], references: [propertyId, id], onDelete: Restrict)
  unitId                 String?          @db.Uuid
  unit                   Unit?            @relation("WorkOrder_unit", fields: [propertyId, unitId], references: [propertyId, id], onDelete: Restrict)
  vendorId               String?          @db.Uuid
  vendor                 Vendor?          @relation("WorkOrder_vendor", fields: [organizationId, vendorId], references: [organizationId, id], onDelete: Restrict)
  estimatePaise          Int?
  approvedLimitPaise     Int?
  approvedByMembershipId String?          @db.Uuid
  ownerMembershipId      String?          @db.Uuid
  owner                  Membership?      @relation("WorkOrder_owner", fields: [organizationId, ownerMembershipId], references: [organizationId, id], onDelete: Restrict)
  blocksUnit             Boolean          @default(false)
  downtimeStart          DateTime?
  downtimeEnd            DateTime?
  affectedBookingIds     String[]
  isRepeatFault          Boolean          @default(false)
  warrantyClaim          Boolean          @default(false)
  closedAt               DateTime?
  createdAt              DateTime         @default(now())
  updatedAt              DateTime         @updatedAt
  inventoryBlocks        InventoryBlock[] @relation("InventoryBlock_workOrder")
  tasks                  Task[]           @relation("Task_workOrder")
  stockMovements         StockMovement[]  @relation("StockMovement_workOrder")

  @@unique([propertyId, id])
}

// ─────────────────────── KITCHEN & INVENTORY ───────────────────────

model StockItem {
  id              String          @id @default(uuid()) @db.Uuid
  organizationId  String          @db.Uuid
  organization    Organization    @relation("StockItem_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  name            String
  category        String
  baseUnit        String // "g", "ml", "pc"
  valuation       ValuationMethod @default(WEIGHTED_AVERAGE)
  shelfLifeDays   Int?
  isPerishable    Boolean         @default(false)
  defaultVendorId String?         @db.Uuid
  defaultVendor   Vendor?         @relation("StockItem_defaultVendor", fields: [organizationId, defaultVendorId], references: [organizationId, id], onDelete: Restrict)
  isActive        Boolean         @default(true)

  createdAt          DateTime            @default(now())
  updatedAt          DateTime            @updatedAt
  unitConversions    UnitConversion[]    @relation("UnitConversion_stockItem")
  stockLevelRules    StockLevelRule[]    @relation("StockLevelRule_stockItem")
  stockBatches       StockBatch[]        @relation("StockBatch_stockItem")
  stockMovements     StockMovement[]     @relation("StockMovement_stockItem")
  stockCountLines    StockCountLine[]    @relation("StockCountLine_stockItem")
  purchaseOrderLines PurchaseOrderLine[] @relation("PurchaseOrderLine_stockItem")
  goodsReceiptLines  GoodsReceiptLine[]  @relation("GoodsReceiptLine_stockItem")
  recipeLines        RecipeLine[]        @relation("RecipeLine_stockItem")

  @@unique([organizationId, id])
  @@unique([organizationId, name])
}

model UnitConversion {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  organization   Organization @relation("UnitConversion_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  stockItemId    String       @db.Uuid
  stockItem      StockItem    @relation("UnitConversion_stockItem", fields: [organizationId, stockItemId], references: [organizationId, id], onDelete: Cascade)
  unitLabel      String // "kg", "crate", "bunch"
  toBaseFactor   Decimal      @db.Decimal(14, 6)

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([stockItemId, unitLabel])
  @@index([organizationId])
}

model StockLocation {
  id             String   @id @default(uuid()) @db.Uuid
  organizationId String   @db.Uuid
  propertyId     String   @db.Uuid
  property       Property @relation("StockLocation_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  name           String // "Main kitchen store", "Cold room"
  isActive       Boolean  @default(true)

  createdAt       DateTime         @default(now())
  updatedAt       DateTime         @updatedAt
  stockLevelRules StockLevelRule[] @relation("StockLevelRule_location")
  stockBatches    StockBatch[]     @relation("StockBatch_location")
  stockMovements  StockMovement[]  @relation("StockMovement_location")
  stockCounts     StockCount[]     @relation("StockCount_location")
  goodsReceipts   GoodsReceipt[]   @relation("GoodsReceipt_location")

  @@unique([propertyId, id])
  @@unique([propertyId, name])
}

model StockLevelRule {
  id             String        @id @default(uuid()) @db.Uuid
  organizationId String        @db.Uuid
  propertyId     String        @db.Uuid
  property       Property      @relation("StockLevelRule_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  stockItemId    String        @db.Uuid
  stockItem      StockItem     @relation("StockLevelRule_stockItem", fields: [organizationId, stockItemId], references: [organizationId, id], onDelete: Restrict)
  locationId     String        @db.Uuid
  location       StockLocation @relation("StockLevelRule_location", fields: [propertyId, locationId], references: [propertyId, id], onDelete: Restrict)
  minQty         Decimal       @db.Decimal(14, 3)
  reorderQty     Decimal       @db.Decimal(14, 3)
  maxQty         Decimal?      @db.Decimal(14, 3)

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([stockItemId, locationId])
  @@index([propertyId])
}

model StockBatch {
  id                 String          @id @default(uuid()) @db.Uuid
  organizationId     String          @db.Uuid
  propertyId         String          @db.Uuid
  property           Property        @relation("StockBatch_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  stockItemId        String          @db.Uuid
  stockItem          StockItem       @relation("StockBatch_stockItem", fields: [organizationId, stockItemId], references: [organizationId, id], onDelete: Restrict)
  locationId         String          @db.Uuid
  location           StockLocation   @relation("StockBatch_location", fields: [propertyId, locationId], references: [propertyId, id], onDelete: Restrict)
  receivedAt         DateTime
  expiresAt          DateTime?
  qtyReceived        Decimal         @db.Decimal(14, 3)
  unitCostPaiseMilli Int // cost per base unit in 1/1000 paise
  valuationSource    String // "supplier_bill" | "farm_policy:<id>" | "estimate"
  goodsReceiptLineId String?         @db.Uuid
  createdAt          DateTime        @default(now())
  updatedAt          DateTime        @updatedAt
  stockMovements     StockMovement[] @relation("StockMovement_batch")

  @@unique([propertyId, id])
}

// Every quantity change; balances are SUM(baseQty) per item/location.

model StockMovement {
  id                 String            @id @default(uuid()) @db.Uuid
  organizationId     String            @db.Uuid
  propertyId         String            @db.Uuid
  property           Property          @relation("StockMovement_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  stockItemId        String            @db.Uuid
  stockItem          StockItem         @relation("StockMovement_stockItem", fields: [organizationId, stockItemId], references: [organizationId, id], onDelete: Restrict)
  locationId         String            @db.Uuid
  location           StockLocation     @relation("StockMovement_location", fields: [propertyId, locationId], references: [propertyId, id], onDelete: Restrict)
  batchId            String?           @db.Uuid
  batch              StockBatch?       @relation("StockMovement_batch", fields: [propertyId, batchId], references: [propertyId, id], onDelete: Restrict)
  type               StockMovementType
  qty                Decimal           @db.Decimal(14, 3) // as entered
  unitLabel          String
  baseQty            Decimal           @db.Decimal(14, 3) // signed, in base unit
  costPaise          Int // signed extended cost
  costSource         String
  occurredAt         DateTime
  mealServiceId      String?           @db.Uuid
  mealService        MealService?      @relation("StockMovement_mealService", fields: [propertyId, mealServiceId], references: [propertyId, id], onDelete: Restrict)
  kitchenOrderId     String?           @db.Uuid
  kitchenOrder       KitchenOrder?     @relation("StockMovement_kitchenOrder", fields: [propertyId, kitchenOrderId], references: [propertyId, id], onDelete: Restrict)
  goodsReceiptLineId String?           @db.Uuid
  goodsReceiptLine   GoodsReceiptLine? @relation("StockMovement_goodsReceiptLine", fields: [propertyId, goodsReceiptLineId], references: [propertyId, id], onDelete: Restrict)
  workOrderId        String?           @db.Uuid
  workOrder          WorkOrder?        @relation("StockMovement_workOrder", fields: [propertyId, workOrderId], references: [propertyId, id], onDelete: Restrict)
  stockCountLineId   String?           @db.Uuid
  reason             String?
  actorMembershipId  String            @db.Uuid
  requestKey         String? // offline idempotency

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([propertyId, requestKey])
  @@index([propertyId, stockItemId, locationId, occurredAt])
}

model StockCount {
  id                     String           @id @default(uuid()) @db.Uuid
  organizationId         String           @db.Uuid
  propertyId             String           @db.Uuid
  property               Property         @relation("StockCount_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  locationId             String           @db.Uuid
  location               StockLocation    @relation("StockCount_location", fields: [propertyId, locationId], references: [propertyId, id], onDelete: Restrict)
  countedAt              DateTime
  countedByMembershipId  String           @db.Uuid
  approvedByMembershipId String?          @db.Uuid
  status                 RequestStatus    @default(PENDING)
  createdAt              DateTime         @default(now())
  updatedAt              DateTime         @updatedAt
  stockCountLines        StockCountLine[] @relation("StockCountLine_count")

  @@unique([propertyId, id])
}

model StockCountLine {
  id             String     @id @default(uuid()) @db.Uuid
  organizationId String     @db.Uuid
  propertyId     String     @db.Uuid
  property       Property   @relation("StockCountLine_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  countId        String     @db.Uuid
  count          StockCount @relation("StockCountLine_count", fields: [propertyId, countId], references: [propertyId, id], onDelete: Cascade)
  stockItemId    String     @db.Uuid
  stockItem      StockItem  @relation("StockCountLine_stockItem", fields: [organizationId, stockItemId], references: [organizationId, id], onDelete: Restrict)
  expectedQty    Decimal    @db.Decimal(14, 3)
  countedQty     Decimal    @db.Decimal(14, 3)
  varianceReason String?
  createdAt      DateTime   @default(now())
  updatedAt      DateTime   @updatedAt

  @@index([propertyId])
}

model PurchaseOrder {
  id                      String              @id @default(uuid()) @db.Uuid
  organizationId          String              @db.Uuid
  propertyId              String              @db.Uuid
  property                Property            @relation("PurchaseOrder_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  vendorId                String?             @db.Uuid
  vendor                  Vendor?             @relation("PurchaseOrder_vendor", fields: [organizationId, vendorId], references: [organizationId, id], onDelete: Restrict)
  status                  PurchaseOrderStatus @default(DRAFT)
  requestedByMembershipId String              @db.Uuid
  approvedByMembershipId  String?             @db.Uuid
  expectedAt              DateTime?
  isPettyPurchase         Boolean             @default(false) // combined screens, distinct records
  notes                   String?
  createdAt               DateTime            @default(now())
  updatedAt               DateTime            @updatedAt
  purchaseOrderLines      PurchaseOrderLine[] @relation("PurchaseOrderLine_purchaseOrder")
  goodsReceipts           GoodsReceipt[]      @relation("GoodsReceipt_purchaseOrder")

  @@unique([propertyId, id])
}

model PurchaseOrderLine {
  id                     String        @id @default(uuid()) @db.Uuid
  organizationId         String        @db.Uuid
  propertyId             String        @db.Uuid
  property               Property      @relation("PurchaseOrderLine_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  purchaseOrderId        String        @db.Uuid
  purchaseOrder          PurchaseOrder @relation("PurchaseOrderLine_purchaseOrder", fields: [propertyId, purchaseOrderId], references: [propertyId, id], onDelete: Cascade)
  stockItemId            String        @db.Uuid
  stockItem              StockItem     @relation("PurchaseOrderLine_stockItem", fields: [organizationId, stockItemId], references: [organizationId, id], onDelete: Restrict)
  qty                    Decimal       @db.Decimal(14, 3)
  unitLabel              String
  expectedUnitPricePaise Int?
  createdAt              DateTime      @default(now())
  updatedAt              DateTime      @updatedAt

  @@index([propertyId])
}

model GoodsReceipt {
  id                     String             @id @default(uuid()) @db.Uuid
  organizationId         String             @db.Uuid
  propertyId             String             @db.Uuid
  property               Property           @relation("GoodsReceipt_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  purchaseOrderId        String?            @db.Uuid
  purchaseOrder          PurchaseOrder?     @relation("GoodsReceipt_purchaseOrder", fields: [propertyId, purchaseOrderId], references: [propertyId, id], onDelete: Restrict)
  vendorId               String?            @db.Uuid
  vendor                 Vendor?            @relation("GoodsReceipt_vendor", fields: [organizationId, vendorId], references: [organizationId, id], onDelete: Restrict)
  locationId             String             @db.Uuid
  location               StockLocation      @relation("GoodsReceipt_location", fields: [propertyId, locationId], references: [propertyId, id], onDelete: Restrict)
  receivedAt             DateTime
  receivedByMembershipId String             @db.Uuid
  qualityNotes           String?
  expenseId              String?            @db.Uuid // the bill — linked once, never a second expense
  expense                Expense?           @relation("GoodsReceipt_expense", fields: [organizationId, expenseId], references: [organizationId, id], onDelete: Restrict)
  isFarmHarvest          Boolean            @default(false)
  createdAt              DateTime           @default(now())
  updatedAt              DateTime           @updatedAt
  goodsReceiptLines      GoodsReceiptLine[] @relation("GoodsReceiptLine_goodsReceipt")

  @@unique([propertyId, id])
}

model GoodsReceiptLine {
  id             String          @id @default(uuid()) @db.Uuid
  organizationId String          @db.Uuid
  propertyId     String          @db.Uuid
  property       Property        @relation("GoodsReceiptLine_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  goodsReceiptId String          @db.Uuid
  goodsReceipt   GoodsReceipt    @relation("GoodsReceiptLine_goodsReceipt", fields: [propertyId, goodsReceiptId], references: [propertyId, id], onDelete: Cascade)
  stockItemId    String          @db.Uuid
  stockItem      StockItem       @relation("GoodsReceiptLine_stockItem", fields: [organizationId, stockItemId], references: [organizationId, id], onDelete: Restrict)
  qtyOrdered     Decimal?        @db.Decimal(14, 3)
  qtyReceived    Decimal         @db.Decimal(14, 3)
  qtyRejected    Decimal         @default(0) @db.Decimal(14, 3)
  unitLabel      String
  unitPricePaise Int?
  expiresAt      DateTime?
  createdAt      DateTime        @default(now())
  updatedAt      DateTime        @updatedAt
  stockMovements StockMovement[] @relation("StockMovement_goodsReceiptLine")

  @@unique([propertyId, id])
}

model MenuItem {
  id                String             @id @default(uuid()) @db.Uuid
  organizationId    String             @db.Uuid
  propertyId        String             @db.Uuid
  property          Property           @relation("MenuItem_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  name              String
  category          String
  description       String?
  diet              DietType
  allergens         String[]
  pricePaise        Int
  taxCategory       TaxCategory        @default(FOOD)
  isFixedMenu       Boolean            @default(false)
  isAlaCarte        Boolean            @default(true)
  isAvailable       Boolean            @default(true)
  sortOrder         Int                @default(0)
  createdAt         DateTime           @default(now())
  updatedAt         DateTime           @updatedAt
  recipes           Recipe[]           @relation("Recipe_menuItem")
  kitchenOrderItems KitchenOrderItem[] @relation("KitchenOrderItem_menuItem")

  @@unique([propertyId, id])
}

model Recipe {
  id             String   @id @default(uuid()) @db.Uuid
  organizationId String   @db.Uuid
  propertyId     String   @db.Uuid
  property       Property @relation("Recipe_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  menuItemId     String   @db.Uuid
  menuItem       MenuItem @relation("Recipe_menuItem", fields: [propertyId, menuItemId], references: [propertyId, id], onDelete: Restrict)
  version        Int
  yieldServings  Decimal  @db.Decimal(10, 2)
  isCurrent      Boolean  @default(true)

  createdAt         DateTime           @default(now())
  updatedAt         DateTime           @updatedAt
  recipeLines       RecipeLine[]       @relation("RecipeLine_recipe")
  kitchenOrderItems KitchenOrderItem[] @relation("KitchenOrderItem_recipe")

  @@unique([propertyId, id])
  @@unique([menuItemId, version])
}

model RecipeLine {
  id             String    @id @default(uuid()) @db.Uuid
  organizationId String    @db.Uuid
  propertyId     String    @db.Uuid
  property       Property  @relation("RecipeLine_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  recipeId       String    @db.Uuid
  recipe         Recipe    @relation("RecipeLine_recipe", fields: [propertyId, recipeId], references: [propertyId, id], onDelete: Cascade)
  stockItemId    String    @db.Uuid
  stockItem      StockItem @relation("RecipeLine_stockItem", fields: [organizationId, stockItemId], references: [organizationId, id], onDelete: Restrict)
  qty            Decimal   @db.Decimal(14, 3)
  unitLabel      String
  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt

  @@index([propertyId])
}

model FixedMenu {
  id             String   @id @default(uuid()) @db.Uuid
  organizationId String   @db.Uuid
  propertyId     String   @db.Uuid
  property       Property @relation("FixedMenu_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  date           DateTime @db.Date
  mealType       MealType
  menuItemIds    String[]
  notes          String?

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([propertyId, date, mealType])
}

// One meal sitting for one population on one date (guests per booking, or staff/vendors).

model MealService {
  id                String            @id @default(uuid()) @db.Uuid
  organizationId    String            @db.Uuid
  propertyId        String            @db.Uuid
  property          Property          @relation("MealService_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  date              DateTime          @db.Date
  mealType          MealType
  population        MealPopulation
  bookingId         String?           @db.Uuid
  booking           Booking?          @relation("MealService_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Restrict)
  plannedAdults     Int               @default(0)
  plannedChildren   Int               @default(0)
  dietCounts        Json // {VEG: 4, JAIN: 1}
  allergyNotes      String?
  actualServings    Int?
  status            MealServiceStatus @default(PLANNED)
  lockedAt          DateTime?
  servedAt          DateTime?
  changeRequestNote String?

  createdAt      DateTime        @default(now())
  updatedAt      DateTime        @updatedAt
  stockMovements StockMovement[] @relation("StockMovement_mealService")

  @@unique([propertyId, id])
  @@unique([propertyId, date, mealType, population, bookingId])
  @@index([propertyId, date])
}

model KitchenOrder {
  id                   String             @id @default(uuid()) @db.Uuid
  organizationId       String             @db.Uuid
  propertyId           String             @db.Uuid
  property             Property           @relation("KitchenOrder_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  bookingId            String             @db.Uuid
  booking              Booking            @relation("KitchenOrder_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Restrict)
  unitId               String?            @db.Uuid
  status               KitchenOrderStatus @default(REQUESTED)
  approvedByGuest      Boolean            @default(false)
  placedByMembershipId String?            @db.Uuid
  notes                String?
  totalPaise           Int
  servedAt             DateTime?
  folioLineId          String?            @db.Uuid
  requestKey           String?

  createdAt         DateTime           @default(now())
  updatedAt         DateTime           @updatedAt
  stockMovements    StockMovement[]    @relation("StockMovement_kitchenOrder")
  kitchenOrderItems KitchenOrderItem[] @relation("KitchenOrderItem_order")

  @@unique([propertyId, id])
  @@unique([propertyId, requestKey])
}

model KitchenOrderItem {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  propertyId     String       @db.Uuid
  property       Property     @relation("KitchenOrderItem_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  orderId        String       @db.Uuid
  order          KitchenOrder @relation("KitchenOrderItem_order", fields: [propertyId, orderId], references: [propertyId, id], onDelete: Cascade)
  menuItemId     String       @db.Uuid
  menuItem       MenuItem     @relation("KitchenOrderItem_menuItem", fields: [propertyId, menuItemId], references: [propertyId, id], onDelete: Restrict)
  recipeId       String?      @db.Uuid
  recipe         Recipe?      @relation("KitchenOrderItem_recipe", fields: [propertyId, recipeId], references: [propertyId, id], onDelete: Restrict)
  quantity       Int
  unitPricePaise Int
  wastedQty      Int          @default(0)
  notes          String?
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt

  @@index([propertyId])
}

// ───────────────────────── ACCOUNTS ─────────────────────────

model Vendor {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  organization   Organization @relation("Vendor_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  name           String
  phone          String?
  gstin          String?
  upiId          String?
  category       String?
  isOwnFarm      Boolean      @default(false)
  isActive       Boolean      @default(true)

  createdAt                 DateTime                   @default(now())
  updatedAt                 DateTime                   @updatedAt
  assets                    Asset[]                    @relation("Asset_vendor")
  amcContracts              AmcContract[]              @relation("AmcContract_vendor")
  workOrders                WorkOrder[]                @relation("WorkOrder_vendor")
  stockItems                StockItem[]                @relation("StockItem_defaultVendor")
  purchaseOrders            PurchaseOrder[]            @relation("PurchaseOrder_vendor")
  goodsReceipts             GoodsReceipt[]             @relation("GoodsReceipt_vendor")
  journalLines              JournalLine[]              @relation("JournalLine_vendor")
  expenses                  Expense[]                  @relation("Expense_vendor")
  recurringExpenseTemplates RecurringExpenseTemplate[] @relation("RecurringExpenseTemplate_vendor")
  disbursements             Disbursement[]             @relation("Disbursement_vendor")

  @@unique([organizationId, id])
  @@unique([organizationId, name])
}

// Accounts belong to a legal entity. Cash accounts have a custodian.

model LedgerAccount {
  id                    String         @id @default(uuid()) @db.Uuid
  organizationId        String         @db.Uuid
  organization          Organization   @relation("LedgerAccount_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  legalEntityId         String         @db.Uuid
  legalEntity           LegalEntity    @relation("LedgerAccount_legalEntity", fields: [organizationId, legalEntityId], references: [organizationId, id], onDelete: Restrict)
  code                  String
  name                  String
  type                  AccountType
  subtype               AccountSubtype
  costBehaviour         CostBehaviour  @default(NOT_APPLICABLE)
  isCapital             Boolean        @default(false)
  sheetCategory         String? // Google Sheets P&L grouping
  parentId              String?        @db.Uuid
  parent                LedgerAccount? @relation("LedgerAccount_parent", fields: [organizationId, parentId], references: [organizationId, id], onDelete: Restrict)
  custodianMembershipId String?        @db.Uuid
  custodian             Membership?    @relation("LedgerAccount_custodian", fields: [organizationId, custodianMembershipId], references: [organizationId, id], onDelete: Restrict)
  propertyId            String?        @db.Uuid // default property dimension
  isSystem              Boolean        @default(false)
  isActive              Boolean        @default(true)

  createdAt                 DateTime                   @default(now())
  updatedAt                 DateTime                   @updatedAt
  paymentProviderAccounts   PaymentProviderAccount[]   @relation("PaymentProviderAccount_ledgerAccount")
  receipts                  Receipt[]                  @relation("Receipt_depositAccount")
  refunds                   Refund[]                   @relation("Refund_paidFromAccount")
  settlements               Settlement[]               @relation("Settlement_bankAccount")
  children                  LedgerAccount[]            @relation("LedgerAccount_parent")
  journalLines              JournalLine[]              @relation("JournalLine_account")
  expenseCategoryAccounts   Expense[]                  @relation("Expense_categoryAccount")
  expenseFundingAccounts    Expense[]                  @relation("Expense_fundingAccount")
  recurringExpenseTemplates RecurringExpenseTemplate[] @relation("RecurringExpenseTemplate_categoryAccount")
  disbursements             Disbursement[]             @relation("Disbursement_fromAccount")
  cashHandoverFromAccounts  CashHandover[]             @relation("CashHandover_fromAccount")
  cashHandoverToAccounts    CashHandover[]             @relation("CashHandover_toAccount")
  transferFromAccounts      Transfer[]                 @relation("Transfer_fromAccount")
  transferToAccounts        Transfer[]                 @relation("Transfer_toAccount")
  bankStatementImports      BankStatementImport[]      @relation("BankStatementImport_account")

  @@unique([organizationId, id])
  @@unique([legalEntityId, code])
}

// Immutable. Balanced (deferred trigger). Corrections = reversal.

model JournalEntry {
  id                String        @id @default(uuid()) @db.Uuid
  organizationId    String        @db.Uuid
  organization      Organization  @relation("JournalEntry_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  legalEntityId     String        @db.Uuid
  legalEntity       LegalEntity   @relation("JournalEntry_legalEntity", fields: [organizationId, legalEntityId], references: [organizationId, id], onDelete: Restrict)
  number            String
  effectiveDate     DateTime      @db.Date // drives the P&L month
  postedAt          DateTime      @default(now())
  memo              String
  sourceType        JournalSource
  sourceId          String?       @db.Uuid
  reversesId        String?       @db.Uuid
  reverses          JournalEntry? @relation("JournalEntry_reverses", fields: [organizationId, reversesId], references: [organizationId, id], onDelete: Restrict)
  actorMembershipId String?       @db.Uuid
  currency          String        @default("INR")

  createdAt      DateTime        @default(now())
  updatedAt      DateTime        @updatedAt
  receipts       Receipt[]       @relation("Receipt_journalEntry")
  refunds        Refund[]        @relation("Refund_journalEntry")
  settlements    Settlement[]    @relation("Settlement_journalEntry")
  journalEntry   JournalEntry?   @relation("JournalEntry_reverses")
  journalLines   JournalLine[]   @relation("JournalLine_journalEntry")
  expenses       Expense[]       @relation("Expense_journalEntry")
  disbursements  Disbursement[]  @relation("Disbursement_journalEntry")
  cashHandovers  CashHandover[]  @relation("CashHandover_journalEntry")
  transfers      Transfer[]      @relation("Transfer_journalEntry")
  payrollPeriods PayrollPeriod[] @relation("PayrollPeriod_journalEntry")

  @@unique([organizationId, id])
  @@unique([organizationId, reversesId])
  @@unique([legalEntityId, number])
  @@unique([organizationId, sourceType, sourceId])
  @@index([legalEntityId, effectiveDate])
}

model JournalLine {
  id             String        @id @default(uuid()) @db.Uuid
  organizationId String        @db.Uuid
  organization   Organization  @relation("JournalLine_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  journalEntryId String        @db.Uuid
  journalEntry   JournalEntry  @relation("JournalLine_journalEntry", fields: [organizationId, journalEntryId], references: [organizationId, id], onDelete: Restrict)
  accountId      String        @db.Uuid
  account        LedgerAccount @relation("JournalLine_account", fields: [organizationId, accountId], references: [organizationId, id], onDelete: Restrict)
  debitPaise     Int           @default(0)
  creditPaise    Int           @default(0)
  propertyId     String?       @db.Uuid // null = shared / unallocated
  bookingId      String?       @db.Uuid
  contactId      String?       @db.Uuid
  vendorId       String?       @db.Uuid
  vendor         Vendor?       @relation("JournalLine_vendor", fields: [organizationId, vendorId], references: [organizationId, id], onDelete: Restrict)
  membershipId   String?       @db.Uuid // custodian / staff payable
  category       String?
  memo           String?

  createdAt             DateTime              @default(now())
  updatedAt             DateTime              @updatedAt
  reconciliationMatches ReconciliationMatch[] @relation("ReconciliationMatch_journalLine")

  @@unique([organizationId, id])
  @@index([organizationId, accountId, journalEntryId])
  @@index([organizationId, propertyId])
  @@index([organizationId, bookingId])
}

model FiscalPeriod {
  id                   String       @id @default(uuid()) @db.Uuid
  organizationId       String       @db.Uuid
  organization         Organization @relation("FiscalPeriod_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  legalEntityId        String       @db.Uuid
  legalEntity          LegalEntity  @relation("FiscalPeriod_legalEntity", fields: [organizationId, legalEntityId], references: [organizationId, id], onDelete: Restrict)
  month                String // "2027-01"
  status               PeriodStatus @default(OPEN)
  checklist            Json?
  lockedAt             DateTime?
  lockedByMembershipId String?      @db.Uuid
  reopenReason         String?

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([legalEntityId, month])
  @@index([organizationId])
}

model AllocationRule {
  id             String           @id @default(uuid()) @db.Uuid
  organizationId String           @db.Uuid
  organization   Organization     @relation("AllocationRule_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  name           String
  method         AllocationMethod
  version        Int
  weights        Json? // {propertyId: weight}
  effectiveFrom  DateTime         @db.Date

  createdAt DateTime  @default(now())
  updatedAt DateTime  @updatedAt
  expenses  Expense[] @relation("Expense_allocationRule")

  @@unique([organizationId, id])
  @@unique([organizationId, name, version])
}

// Spend / supplier bill. Approval, recognition and payment are separate.

model Expense {
  id                     String               @id @default(uuid()) @db.Uuid
  organizationId         String               @db.Uuid
  organization           Organization         @relation("Expense_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  legalEntityId          String               @db.Uuid
  legalEntity            LegalEntity          @relation("Expense_legalEntity", fields: [organizationId, legalEntityId], references: [organizationId, id], onDelete: Restrict)
  propertyId             String?              @db.Uuid // null = shared (see allocations)
  vendorId               String?              @db.Uuid
  vendor                 Vendor?              @relation("Expense_vendor", fields: [organizationId, vendorId], references: [organizationId, id], onDelete: Restrict)
  categoryAccountId      String               @db.Uuid
  categoryAccount        LedgerAccount        @relation("Expense_categoryAccount", fields: [organizationId, categoryAccountId], references: [organizationId, id], onDelete: Restrict)
  status                 ExpenseStatus        @default(DRAFT)
  description            String
  billRef                String?
  amountPaise            Int
  taxPaise               Int                  @default(0)
  totalPaise             Int
  incurredAt             DateTime
  dueDate                DateTime?            @db.Date
  fundingSource          FundingSource
  fundingAccountId       String?              @db.Uuid // custodian cash / bank when paid on the spot
  fundingAccount         LedgerAccount?       @relation("Expense_fundingAccount", fields: [organizationId, fundingAccountId], references: [organizationId, id], onDelete: Restrict)
  spentByMembershipId    String               @db.Uuid
  spentBy                Membership           @relation("Expense_spentBy", fields: [organizationId, spentByMembershipId], references: [organizationId, id], onDelete: Restrict)
  approvedByMembershipId String?              @db.Uuid
  approvedAt             DateTime?
  receiptMediaIds        String[]
  missingReceiptReason   String?
  taskId                 String?              @db.Uuid
  workOrderId            String?              @db.Uuid
  occurrenceId           String?              @db.Uuid
  occurrence             RecurringOccurrence? @relation("Expense_occurrence", fields: [organizationId, occurrenceId], references: [organizationId, id], onDelete: Restrict)
  allocationRuleId       String?              @db.Uuid
  allocationRule         AllocationRule?      @relation("Expense_allocationRule", fields: [organizationId, allocationRuleId], references: [organizationId, id], onDelete: Restrict)
  requestKey             String?
  journalEntryId         String?              @db.Uuid
  journalEntry           JournalEntry?        @relation("Expense_journalEntry", fields: [organizationId, journalEntryId], references: [organizationId, id], onDelete: Restrict)

  createdAt          DateTime            @default(now())
  updatedAt          DateTime            @updatedAt
  goodsReceipts      GoodsReceipt[]      @relation("GoodsReceipt_expense")
  expenseAllocations ExpenseAllocation[] @relation("ExpenseAllocation_expense")
  disbursements      Disbursement[]      @relation("Disbursement_expense")

  @@unique([organizationId, id])
  @@unique([organizationId, occurrenceId])
  @@unique([organizationId, requestKey])
  @@index([organizationId, status])
  @@index([organizationId, vendorId, billRef])
}

model ExpenseAllocation {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  organization   Organization @relation("ExpenseAllocation_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  expenseId      String       @db.Uuid
  expense        Expense      @relation("ExpenseAllocation_expense", fields: [organizationId, expenseId], references: [organizationId, id], onDelete: Cascade)
  propertyId     String       @db.Uuid
  amountPaise    Int
  ruleVersion    Int?

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([expenseId, propertyId])
  @@index([organizationId])
}

model RecurringExpenseTemplate {
  id                   String                @id @default(uuid()) @db.Uuid
  organizationId       String                @db.Uuid
  organization         Organization          @relation("RecurringExpenseTemplate_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  name                 String
  propertyId           String?               @db.Uuid
  vendorId             String?               @db.Uuid
  vendor               Vendor?               @relation("RecurringExpenseTemplate_vendor", fields: [organizationId, vendorId], references: [organizationId, id], onDelete: Restrict)
  categoryAccountId    String                @db.Uuid
  categoryAccount      LedgerAccount         @relation("RecurringExpenseTemplate_categoryAccount", fields: [organizationId, categoryAccountId], references: [organizationId, id], onDelete: Restrict)
  recurrence           String // RRULE
  expectedPaise        Int
  taxAssumptionBp      Int                   @default(0)
  dueDayOffset         Int                   @default(0)
  autoCreate           Boolean               @default(false)
  isActive             Boolean               @default(true)
  createdAt            DateTime              @default(now())
  updatedAt            DateTime              @updatedAt
  recurringOccurrences RecurringOccurrence[] @relation("RecurringOccurrence_template")

  @@unique([organizationId, id])
}

model RecurringOccurrence {
  id             String                   @id @default(uuid()) @db.Uuid
  organizationId String                   @db.Uuid
  organization   Organization             @relation("RecurringOccurrence_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  templateId     String                   @db.Uuid
  template       RecurringExpenseTemplate @relation("RecurringOccurrence_template", fields: [organizationId, templateId], references: [organizationId, id], onDelete: Restrict)
  occurrenceKey  String // deterministic: template + period
  dueDate        DateTime                 @db.Date
  expectedPaise  Int
  status         OccurrenceStatus         @default(FORECAST)

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  expense   Expense? @relation("Expense_occurrence")

  @@unique([organizationId, id])
  @@unique([organizationId, occurrenceKey])
}

// Money out: pays an expense, advances a supplier, reimburses staff, pays wages.

model Disbursement {
  id                    String              @id @default(uuid()) @db.Uuid
  organizationId        String              @db.Uuid
  organization          Organization        @relation("Disbursement_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  legalEntityId         String              @db.Uuid
  legalEntity           LegalEntity         @relation("Disbursement_legalEntity", fields: [organizationId, legalEntityId], references: [organizationId, id], onDelete: Restrict)
  purpose               DisbursementPurpose
  amountPaise           Int
  paidAt                DateTime
  fromAccountId         String              @db.Uuid
  fromAccount           LedgerAccount       @relation("Disbursement_fromAccount", fields: [organizationId, fromAccountId], references: [organizationId, id], onDelete: Restrict)
  expenseId             String?             @db.Uuid
  expense               Expense?            @relation("Disbursement_expense", fields: [organizationId, expenseId], references: [organizationId, id], onDelete: Restrict)
  vendorId              String?             @db.Uuid
  vendor                Vendor?             @relation("Disbursement_vendor", fields: [organizationId, vendorId], references: [organizationId, id], onDelete: Restrict)
  payeeMembershipId     String?             @db.Uuid
  payee                 Membership?         @relation("Disbursement_payee", fields: [organizationId, payeeMembershipId], references: [organizationId, id], onDelete: Restrict)
  payrollLineId         String?             @db.Uuid
  reference             String?
  createdByMembershipId String              @db.Uuid
  journalEntryId        String?             @db.Uuid
  journalEntry          JournalEntry?       @relation("Disbursement_journalEntry", fields: [organizationId, journalEntryId], references: [organizationId, id], onDelete: Restrict)
  createdAt             DateTime            @default(now())
  updatedAt             DateTime            @updatedAt

  @@index([organizationId])
}

// Weekly caretaker -> admin handover (E6). Transfer, never revenue.

model CashHandover {
  id                         String         @id @default(uuid()) @db.Uuid
  organizationId             String         @db.Uuid
  organization               Organization   @relation("CashHandover_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  propertyId                 String?        @db.Uuid
  fromAccountId              String         @db.Uuid
  fromAccount                LedgerAccount  @relation("CashHandover_fromAccount", fields: [organizationId, fromAccountId], references: [organizationId, id], onDelete: Restrict)
  toAccountId                String         @db.Uuid
  toAccount                  LedgerAccount  @relation("CashHandover_toAccount", fields: [organizationId, toAccountId], references: [organizationId, id], onDelete: Restrict)
  periodFrom                 DateTime
  periodTo                   DateTime
  expectedPaise              Int
  countedPaise               Int
  denominations              Json?
  variancePaise              Int
  status                     HandoverStatus @default(INITIATED)
  initiatedByMembershipId    String         @db.Uuid
  initiatedBy                Membership     @relation("CashHandover_initiatedBy", fields: [organizationId, initiatedByMembershipId], references: [organizationId, id], onDelete: Restrict)
  acknowledgedByMembershipId String?        @db.Uuid
  acknowledgedBy             Membership?    @relation("CashHandover_acknowledgedBy", fields: [organizationId, acknowledgedByMembershipId], references: [organizationId, id], onDelete: Restrict)
  acknowledgedAt             DateTime?
  disputeNote                String?
  journalEntryId             String?        @db.Uuid
  journalEntry               JournalEntry?  @relation("CashHandover_journalEntry", fields: [organizationId, journalEntryId], references: [organizationId, id], onDelete: Restrict)
  createdAt                  DateTime       @default(now())
  updatedAt                  DateTime       @updatedAt

  @@index([organizationId])
}

// Bank deposits, bank-to-bank, owner capital (deferred), loan movements.

model Transfer {
  id                    String        @id @default(uuid()) @db.Uuid
  organizationId        String        @db.Uuid
  organization          Organization  @relation("Transfer_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  legalEntityId         String        @db.Uuid
  legalEntity           LegalEntity   @relation("Transfer_legalEntity", fields: [organizationId, legalEntityId], references: [organizationId, id], onDelete: Restrict)
  fromAccountId         String        @db.Uuid
  fromAccount           LedgerAccount @relation("Transfer_fromAccount", fields: [organizationId, fromAccountId], references: [organizationId, id], onDelete: Restrict)
  toAccountId           String        @db.Uuid
  toAccount             LedgerAccount @relation("Transfer_toAccount", fields: [organizationId, toAccountId], references: [organizationId, id], onDelete: Restrict)
  amountPaise           Int
  transferDate          DateTime      @db.Date
  reference             String?
  createdByMembershipId String        @db.Uuid
  journalEntryId        String?       @db.Uuid
  journalEntry          JournalEntry? @relation("Transfer_journalEntry", fields: [organizationId, journalEntryId], references: [organizationId, id], onDelete: Restrict)
  createdAt             DateTime      @default(now())
  updatedAt             DateTime      @updatedAt

  @@index([organizationId])
}

model BankStatementImport {
  id                     String        @id @default(uuid()) @db.Uuid
  organizationId         String        @db.Uuid
  organization           Organization  @relation("BankStatementImport_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  accountId              String        @db.Uuid
  account                LedgerAccount @relation("BankStatementImport_account", fields: [organizationId, accountId], references: [organizationId, id], onDelete: Restrict)
  fileSha256             String
  periodFrom             DateTime      @db.Date
  periodTo               DateTime      @db.Date
  closingBalancePaise    Int
  importedByMembershipId String        @db.Uuid

  createdAt          DateTime            @default(now())
  updatedAt          DateTime            @updatedAt
  bankStatementLines BankStatementLine[] @relation("BankStatementLine_import")

  @@unique([organizationId, id])
  @@unique([accountId, fileSha256])
}

model BankStatementLine {
  id             String              @id @default(uuid()) @db.Uuid
  organizationId String              @db.Uuid
  organization   Organization        @relation("BankStatementLine_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  importId       String              @db.Uuid
  import         BankStatementImport @relation("BankStatementLine_import", fields: [organizationId, importId], references: [organizationId, id], onDelete: Cascade)
  txnDate        DateTime            @db.Date
  description    String
  amountPaise    Int // signed
  bankRef        String?
  lineHash       String

  createdAt             DateTime              @default(now())
  updatedAt             DateTime              @updatedAt
  reconciliationMatches ReconciliationMatch[] @relation("ReconciliationMatch_statementLine")

  @@unique([organizationId, id])
  @@unique([importId, lineHash])
}

// Many-to-many: one statement line can settle many entries and vice versa.

model ReconciliationMatch {
  id                      String            @id @default(uuid()) @db.Uuid
  organizationId          String            @db.Uuid
  organization            Organization      @relation("ReconciliationMatch_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  statementLineId         String            @db.Uuid
  statementLine           BankStatementLine @relation("ReconciliationMatch_statementLine", fields: [organizationId, statementLineId], references: [organizationId, id], onDelete: Restrict)
  journalLineId           String            @db.Uuid
  journalLine             JournalLine       @relation("ReconciliationMatch_journalLine", fields: [organizationId, journalLineId], references: [organizationId, id], onDelete: Restrict)
  amountPaise             Int
  confidence              Int? // suggestion score; null = manual
  confirmedByMembershipId String            @db.Uuid

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([statementLineId, journalLineId])
  @@index([organizationId])
}

// ──────────────────── PEOPLE: ATTENDANCE & PAYROLL ────────────────────

model StaffProfile {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  organization   Organization @relation("StaffProfile_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  membershipId   String       @db.Uuid
  membership     Membership   @relation("StaffProfile_membership", fields: [organizationId, membershipId], references: [organizationId, id], onDelete: Restrict)
  legalEntityId  String       @db.Uuid
  legalEntity    LegalEntity  @relation("StaffProfile_legalEntity", fields: [organizationId, legalEntityId], references: [organizationId, id], onDelete: Restrict)
  designation    String
  payBasis       PayBasis
  payRatePaise   Int
  joiningDate    DateTime     @db.Date
  leavingDate    DateTime?    @db.Date
  bankDetailsRef String? // vault reference
  statutory      Json? // PF/ESI flags, configured by a qualified reviewer
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt

  @@unique([organizationId, membershipId])
}

model Shift {
  id             String     @id @default(uuid()) @db.Uuid
  organizationId String     @db.Uuid
  propertyId     String     @db.Uuid
  property       Property   @relation("Shift_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  membershipId   String     @db.Uuid
  membership     Membership @relation("Shift_membership", fields: [organizationId, membershipId], references: [organizationId, id], onDelete: Restrict)
  date           DateTime   @db.Date
  startAt        DateTime
  endAt          DateTime
  isWeeklyOff    Boolean    @default(false)

  createdAt        DateTime          @default(now())
  updatedAt        DateTime          @updatedAt
  attendanceEvents AttendanceEvent[] @relation("AttendanceEvent_shift")

  @@unique([propertyId, id])
  @@unique([membershipId, date, startAt])
}

// Rotating on-site QR (one of several proof signals).

model OnsiteChallenge {
  id             String   @id @default(uuid()) @db.Uuid
  organizationId String   @db.Uuid
  propertyId     String   @db.Uuid
  property       Property @relation("OnsiteChallenge_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  codeHash       String
  validFrom      DateTime
  validTo        DateTime
  displayDevice  String?

  createdAt        DateTime          @default(now())
  updatedAt        DateTime          @updatedAt
  attendanceEvents AttendanceEvent[] @relation("AttendanceEvent_challenge")

  @@unique([propertyId, id])
  @@index([propertyId, validTo])
}

model AttendanceEvent {
  id                     String              @id @default(uuid()) @db.Uuid
  organizationId         String              @db.Uuid
  propertyId             String              @db.Uuid
  property               Property            @relation("AttendanceEvent_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  membershipId           String              @db.Uuid
  membership             Membership          @relation("AttendanceEvent_membership", fields: [organizationId, membershipId], references: [organizationId, id], onDelete: Restrict)
  shiftId                String?             @db.Uuid
  shift                  Shift?              @relation("AttendanceEvent_shift", fields: [propertyId, shiftId], references: [propertyId, id], onDelete: Restrict)
  type                   AttendanceEventType
  serverAt               DateTime            @default(now()) // authoritative
  deviceAt               DateTime?
  sessionId              String?
  latitude               Decimal?            @db.Decimal(9, 6)
  longitude              Decimal?            @db.Decimal(9, 6)
  accuracyM              Int?
  fixAgeSeconds          Int?
  challengeId            String?             @db.Uuid
  challenge              OnsiteChallenge?    @relation("AttendanceEvent_challenge", fields: [propertyId, challengeId], references: [propertyId, id], onDelete: Restrict)
  selfieMediaId          String?             @db.Uuid
  queuedOffline          Boolean             @default(false)
  verification           VerificationState   @default(UNVERIFIED)
  flags                  String[] // "outside_geofence", "stale_fix", "reused_photo", "no_challenge"
  reviewedByMembershipId String?             @db.Uuid
  reviewedAt             DateTime?
  requestKey             String?

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([propertyId, requestKey])
  @@index([membershipId, serverAt])
}

model StaffRequest {
  id                    String           @id @default(uuid()) @db.Uuid
  organizationId        String           @db.Uuid
  organization          Organization     @relation("StaffRequest_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  membershipId          String           @db.Uuid
  membership            Membership       @relation("StaffRequest_membership", fields: [organizationId, membershipId], references: [organizationId, id], onDelete: Restrict)
  kind                  StaffRequestKind
  dateFrom              DateTime         @db.Date
  dateTo                DateTime         @db.Date
  minutes               Int?
  reason                String
  status                RequestStatus    @default(PENDING)
  decidedByMembershipId String?          @db.Uuid
  decidedAt             DateTime?
  createdAt             DateTime         @default(now())
  updatedAt             DateTime         @updatedAt

  @@index([organizationId])
}

model PayrollPeriod {
  id                     String        @id @default(uuid()) @db.Uuid
  organizationId         String        @db.Uuid
  organization           Organization  @relation("PayrollPeriod_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  legalEntityId          String        @db.Uuid
  legalEntity            LegalEntity   @relation("PayrollPeriod_legalEntity", fields: [organizationId, legalEntityId], references: [organizationId, id], onDelete: Restrict)
  month                  String
  status                 PayrollStatus @default(PREVIEW)
  approvedByMembershipId String?       @db.Uuid
  lockedAt               DateTime?
  journalEntryId         String?       @db.Uuid
  journalEntry           JournalEntry? @relation("PayrollPeriod_journalEntry", fields: [organizationId, journalEntryId], references: [organizationId, id], onDelete: Restrict)

  createdAt    DateTime      @default(now())
  updatedAt    DateTime      @updatedAt
  payrollLines PayrollLine[] @relation("PayrollLine_period")

  @@unique([organizationId, id])
  @@unique([legalEntityId, month])
}

model PayrollLine {
  id                     String        @id @default(uuid()) @db.Uuid
  organizationId         String        @db.Uuid
  organization           Organization  @relation("PayrollLine_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  periodId               String        @db.Uuid
  period                 PayrollPeriod @relation("PayrollLine_period", fields: [organizationId, periodId], references: [organizationId, id], onDelete: Restrict)
  membershipId           String        @db.Uuid
  membership             Membership    @relation("PayrollLine_membership", fields: [organizationId, membershipId], references: [organizationId, id], onDelete: Restrict)
  scheduledDays          Decimal       @db.Decimal(6, 2)
  verifiedDays           Decimal       @db.Decimal(6, 2) // only VERIFIED attendance counts
  leaveDays              Decimal       @db.Decimal(6, 2)
  overtimeMinutes        Int           @default(0)
  grossPaise             Int
  advancesRecoveredPaise Int           @default(0)
  reimbursementsPaise    Int           @default(0)
  adjustments            Json?
  deductionsPaise        Int           @default(0)
  netPaise               Int
  payslipStorageKey      String?

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([periodId, membershipId])
  @@index([organizationId])
}

// ───────────────────────────── REVIEWS ─────────────────────────────

model ReviewInvite {
  id             String    @id @default(uuid()) @db.Uuid
  organizationId String    @db.Uuid
  propertyId     String    @db.Uuid
  property       Property  @relation("ReviewInvite_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  bookingId      String    @db.Uuid
  booking        Booking   @relation("ReviewInvite_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Restrict)
  tokenHash      String    @unique
  sentAt         DateTime?
  expiresAt      DateTime
  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt

  @@unique([propertyId, bookingId])
}

model Review {
  id                     String       @id @default(uuid()) @db.Uuid
  organizationId         String       @db.Uuid
  propertyId             String       @db.Uuid
  property               Property     @relation("Review_property", fields: [organizationId, propertyId], references: [organizationId, id], onDelete: Restrict)
  bookingId              String?      @db.Uuid
  booking                Booking?     @relation("Review_booking", fields: [propertyId, bookingId], references: [propertyId, id], onDelete: Restrict)
  contactId              String?      @db.Uuid
  rating                 Int
  subRatings             Json?
  body                   String?
  authorDisplayName      String
  publicationConsent     Boolean      @default(false)
  state                  ReviewState  @default(NEW)
  publishState           PublishState @default(NOT_ELIGIBLE)
  approvedByMembershipId String?      @db.Uuid
  publishedAt            DateTime?
  redactedBody           String?
  improvementTaskId      String?      @db.Uuid
  improvementTask        Task?        @relation("Review_improvementTask", fields: [propertyId, improvementTaskId], references: [propertyId, id], onDelete: Restrict)
  responseBody           String?
  createdAt              DateTime     @default(now())
  updatedAt              DateTime     @updatedAt

  @@unique([propertyId, bookingId])
}

// ─────────────────────── EXPORTS (Google Sheets) ───────────────────────

model ExportTarget {
  id                       String         @id @default(uuid()) @db.Uuid
  organizationId           String         @db.Uuid
  organization             Organization   @relation("ExportTarget_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  legalEntityId            String?        @db.Uuid
  name                     String
  spreadsheetId            String
  tabs                     String[]
  includesRestricted       Boolean        @default(false) // payroll/guest PII tabs need explicit opt-in
  configuredByMembershipId String         @db.Uuid
  isActive                 Boolean        @default(true)
  createdAt                DateTime       @default(now())
  updatedAt                DateTime       @updatedAt
  exportRuns               ExportRun[]    @relation("ExportRun_target")
  exportRecords            ExportRecord[] @relation("ExportRecord_target")

  @@unique([organizationId, id])
}

model ExportRun {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  organization   Organization @relation("ExportRun_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  targetId       String       @db.Uuid
  target         ExportTarget @relation("ExportRun_target", fields: [organizationId, targetId], references: [organizationId, id], onDelete: Restrict)
  status         JobStatus    @default(QUEUED)
  revision       Int
  rowsUpserted   Int          @default(0)
  error          String?
  finishedAt     DateTime?
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt

  @@index([organizationId])
}

model ExportRecord {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  organization   Organization @relation("ExportRecord_organization", fields: [organizationId], references: [id], onDelete: Restrict)
  targetId       String       @db.Uuid
  target         ExportTarget @relation("ExportRecord_target", fields: [organizationId, targetId], references: [organizationId, id], onDelete: Restrict)
  tab            String
  sourceType     String
  sourceId       String       @db.Uuid
  revision       Int
  rowHash        String
  lastExportedAt DateTime

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([targetId, tab, sourceType, sourceId])
  @@index([organizationId])
}
```

### 2.3 Constraints Prisma can't express (`prisma/sql/*.sql`)

```sql
-- ── 010_inventory.sql ──────────────────────────────────────────────
ALTER TABLE "ResourceClaim"
  ADD CONSTRAINT rc_times    CHECK ("endAt" > "startAt" AND "blockedUntil" >= "endAt"),
  ADD CONSTRAINT rc_hold     CHECK ("holdExpiresAt" IS NULL OR "active"),
  ADD CONSTRAINT rc_source   CHECK (
        ("kind" IN ('BOOKING','CHECKOUT_HOLD','MANUAL_HOLD') AND "bookingProductId" IS NOT NULL
                                    AND "blockId" IS NULL AND "channelReservationId" IS NULL)
     OR ("kind" IN ('OWNER_BLOCK','MAINTENANCE') AND "blockId" IS NOT NULL
                                    AND "bookingProductId" IS NULL AND "channelReservationId" IS NULL)
     OR ("kind" = 'CHANNEL' AND "channelReservationId" IS NOT NULL AND "blockId" IS NULL));
     -- a CHANNEL claim may also gain a bookingProductId once the channel booking is approved

-- THE double-booking guard. blockedUntil = endAt + turnover buffer (2h for FarmFete).
ALTER TABLE "ResourceClaim"
  ADD CONSTRAINT rc_no_overlap EXCLUDE USING gist (
        "organizationId" WITH =,
        "unitId"         WITH =,
        tstzrange("startAt", "blockedUntil", '[)') WITH &&
  ) WHERE ("active");

-- Manual holds can never exceed the property maximum (24h, B4).
CREATE TRIGGER rc_manual_hold_max BEFORE INSERT OR UPDATE ON "ResourceClaim"
  FOR EACH ROW WHEN (NEW."kind" = 'MANUAL_HOLD') EXECUTE FUNCTION fn_assert_manual_hold_within_max();

ALTER TABLE "InventoryBlock" ADD CONSTRAINT blk_times CHECK ("endAt" > "startAt");

-- ── 020_booking.sql ────────────────────────────────────────────────
ALTER TABLE "Booking"
  ADD CONSTRAINT bk_times CHECK ("endAt" > "startAt" AND "checkOutDate" >= "checkInDate"),
  ADD CONSTRAINT bk_pax   CHECK ("adults" >= 1),
  ADD CONSTRAINT bk_hold  CHECK ("status" NOT IN ('AWAITING_PAYMENT','HELD') OR "holdExpiresAt" IS NOT NULL);

-- Confirmation gate (B-S04) enforced in the database too:
-- status may become CONFIRMED only if verified allocations >= STAY folio total.
CREATE TRIGGER bk_confirm_gate BEFORE UPDATE OF "status" ON "Booking"
  FOR EACH ROW WHEN (NEW."status" = 'CONFIRMED' AND OLD."status" <> 'CONFIRMED')
  EXECUTE FUNCTION fn_assert_fully_paid();
CREATE TRIGGER bk_transition_guard BEFORE UPDATE OF "status" ON "Booking"
  FOR EACH ROW EXECUTE FUNCTION fn_booking_transition_allowed();   -- pairs from §3

CREATE UNIQUE INDEX bguest_one_primary ON "BookingGuest" ("bookingId") WHERE "isPrimary";
CREATE UNIQUE INDEX policy_one_approved ON "Policy" ("propertyId","kind")
  WHERE "status" = 'APPROVED' AND "effectiveTo" IS NULL;
CREATE UNIQUE INDEX meal_service_unique ON "MealService"
  ("propertyId","date","mealType","population","bookingId") NULLS NOT DISTINCT;
CREATE UNIQUE INDEX seasonrate_base ON "SeasonRate" ("propertyId","ratePlanId") WHERE "seasonId" IS NULL;

-- ── 030_money.sql ──────────────────────────────────────────────────
ALTER TABLE "JournalLine" ADD CONSTRAINT jl_one_side CHECK (
  ("debitPaise" > 0 AND "creditPaise" = 0) OR ("creditPaise" > 0 AND "debitPaise" = 0));
CREATE CONSTRAINT TRIGGER je_balanced AFTER INSERT ON "JournalLine"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_assert_entry_balanced();
  -- SUM(debit) = SUM(credit), >= 2 lines, and every line's account belongs to the entry's legal entity
CREATE TRIGGER je_immutable BEFORE UPDATE OR DELETE ON "JournalEntry" FOR EACH ROW EXECUTE FUNCTION fn_forbid();
CREATE TRIGGER jl_immutable BEFORE UPDATE OR DELETE ON "JournalLine"  FOR EACH ROW EXECUTE FUNCTION fn_forbid();
CREATE TRIGGER je_period_open BEFORE INSERT ON "JournalEntry" FOR EACH ROW EXECUTE FUNCTION fn_assert_period_open();
CREATE TRIGGER fl_void_only BEFORE UPDATE OR DELETE ON "FolioLine" FOR EACH ROW EXECUTE FUNCTION fn_folio_void_only();
CREATE TRIGGER inv_issued_frozen BEFORE UPDATE ON "Invoice" FOR EACH ROW EXECUTE FUNCTION fn_invoice_frozen_after_issue();
CREATE TRIGGER rcpt_post_only_verified BEFORE UPDATE OF "journalEntryId" ON "Receipt"
  FOR EACH ROW EXECUTE FUNCTION fn_assert_receipt_verified();
CREATE TRIGGER refund_cap BEFORE INSERT OR UPDATE ON "Refund" FOR EACH ROW EXECUTE FUNCTION fn_refund_within_refundable();
CREATE TRIGGER rcpt_no_self_verify BEFORE UPDATE OF "verifiedByMembershipId" ON "Receipt"
  FOR EACH ROW EXECUTE FUNCTION fn_assert_verifier_differs_from_enterer();   -- D-S03

ALTER TABLE "Receipt"      ADD CONSTRAINT rc_amount  CHECK ("amountPaise" > 0);
ALTER TABLE "Refund"       ADD CONSTRAINT rf_amount  CHECK ("amountPaise" > 0);
ALTER TABLE "Expense"      ADD CONSTRAINT ex_total   CHECK ("totalPaise" = "amountPaise" + "taxPaise");
ALTER TABLE "CashHandover" ADD CONSTRAINT ch_var     CHECK ("variancePaise" = "countedPaise" - "expectedPaise"),
                           ADD CONSTRAINT ch_accts   CHECK ("fromAccountId" <> "toAccountId");
ALTER TABLE "Transfer"     ADD CONSTRAINT tr_accts   CHECK ("fromAccountId" <> "toAccountId" AND "amountPaise" > 0);
ALTER TABLE "Coupon"       ADD CONSTRAINT cp_uses    CHECK ("maxUses" IS NULL OR "usesCount" <= "maxUses");
ALTER TABLE "Review"       ADD CONSTRAINT rv_rating  CHECK ("rating" BETWEEN 1 AND 5);
-- Publication rule F5: published only if rating >= 4 AND approved by an admin
ALTER TABLE "Review"       ADD CONSTRAINT rv_publish CHECK ("publishState" <> 'PUBLISHED'
                                  OR ("rating" >= 4 AND "approvedByMembershipId" IS NOT NULL AND "publicationConsent"));
-- Expense allocations must sum to the expense (deferred trigger), so property P&L ties to source
CREATE CONSTRAINT TRIGGER ex_alloc_sum AFTER INSERT OR UPDATE ON "ExpenseAllocation"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_assert_allocations_sum();

-- ── 040_people.sql ─────────────────────────────────────────────────
-- Payroll can only count VERIFIED attendance (TEST-09)
CREATE TRIGGER pl_verified_only BEFORE INSERT OR UPDATE ON "PayrollLine"
  FOR EACH ROW EXECUTE FUNCTION fn_assert_days_match_verified_attendance();

-- ── 050_search.sql ─────────────────────────────────────────────────
CREATE INDEX contact_name_trgm  ON "Contact" USING gin (("firstName"||' '||coalesce("lastName",'')) gin_trgm_ops);
CREATE INDEX contact_phone_trgm ON "Contact" USING gin ("phoneE164" gin_trgm_ops);

-- ── 060_rls.sql ────────────────────────────────────────────────────
-- Every tenant table T (organisation boundary):
ALTER TABLE "T" ENABLE ROW LEVEL SECURITY;  ALTER TABLE "T" FORCE ROW LEVEL SECURITY;
CREATE POLICY org_isolation ON "T"
  USING ("organizationId" = current_setting('app.org_id')::uuid)
  WITH CHECK ("organizationId" = current_setting('app.org_id')::uuid);
-- Property-scoped tables add assignment (managers/staff see only their properties):
CREATE POLICY property_assignment ON "T" AS RESTRICTIVE
  USING ("propertyId" = ANY (string_to_array(current_setting('app.property_ids'), ',')::uuid[]));
-- Runtime role app_rw: NOBYPASSRLS, not table owner. Migrations: app_owner. (H-S04)
-- Books-of-accounts tables additionally require current_setting('app.can_view_books') = 'true'.

-- ── 070_views.sql ──────────────────────────────────────────────────
-- v_unit_availability(propertyId, unitId, from, to, reason)           DASH-02
-- v_next30_bookings(propertyId, ...)                                  DASH-01
-- v_next30_spend(organizationId, ...)  forecast ∪ committed ∪ paid    DASH-03 (no double count)
-- v_account_balance(legalEntityId, accountId, asOf)                   DASH-04
-- v_work_completed_30d(propertyId, ...)                               DASH-05
-- v_maintenance_pipeline(propertyId, ...)                             DASH-06
-- mv_pnl_cash_monthly(legalEntityId, propertyId, month, accountId, amount)  G-S08
-- mv_stay_kpis_daily(propertyId, date, unitNightsSold, unitNightsSaleable, stayValue)  G-S09
-- v_stock_on_hand(propertyId, locationId, stockItemId, qty, value)
-- v_meal_cost(propertyId, date, mealType, population, ingredientCost, servings, costPerServing)  E-S12
-- v_cash_book(accountId, date, opening, receipts, transfersIn, expenses, transfersOut, closing)  E-S14
```

### 2.4 How double-booking is prevented at the database level

**What's claimed.** A booking sells a *Product*. Papa's Villa, The Vanity and The Nest are each a product claiming one unit; **Entire Farm** claims all three (B-S01). For each claimed unit the engine inserts one `ResourceClaim` row with `[startAt, blockedUntil)`:

- `startAt` = check-in date at 12:30 IST (or the approved early check-in time; for events, setup start)
- `endAt` = check-out date at 10:30 IST (or approved late checkout / event cleanup end)
- `blockedUntil` = `endAt + turnoverBufferMinutes` (120)

Checkout at 10:30 plus the 2h buffer runs to exactly 12:30, so back-to-back stays fit with zero slack. An early check-in or late checkout therefore conflicts automatically unless the adjacent slot is free. Shortening the buffer silently isn't possible (B-S02).

**The guarantee.** `rc_no_overlap` forbids two active claims on the same unit whose ranges overlap, whatever writes them: website checkout, manager, caretaker, iCal sync, events, maintenance or a script. Two racing transactions can't both commit; the loser gets SQLSTATE `23P01`. **Entire Farm vs a single unit** is not a special case: Entire Farm inserts three rows in one transaction, so it fails as a whole if any unit is taken, and a later unit booking fails if Entire Farm holds it (TEST-02).

**Channel bookings (B8, B-S08).** Each imported reservation is stored once, keyed by connector and external id, and immediately creates a protective `CHANNEL` claim, *before* admin approval. If that claim conflicts with a direct booking, the reservation is marked `CONFLICT`, admin is alerted and nothing is discarded. Stale feeds (beyond the 15–60 minute target) show a red banner on the availability board. They are never hidden behind a green calendar.

**Holds.**

| Hold | Who | Expiry | Guard |
|---|---|---|---|
| `MANUAL_HOLD` | Manager/admin only | ≤ 24h (B4 [C]), with reason + contact | Trigger `rc_manual_hold_max` |
| `CHECKOUT_HOLD` | Website checkout | `checkoutHoldMinutes` (15 proposed, Q9) | Sweeper + inline release |

Expired holds are released by a sweeper job every minute. They're also released *inline*: any new claim first deactivates expired holds that overlap it, in the same transaction. A stale hold never blocks a real guest.

#### Online checkout race, end to end

```
Guest A and Guest B both try The Nest, 20–22 Dec.

1. POST /api/checkout/hold (both)
   BEGIN
     re-price on the server → Quote v1 (ACCEPTED, inputs + ruleVersion snapshot)
     release expired holds overlapping the range
     INSERT Booking(AWAITING_PAYMENT, holdExpiresAt), BookingProduct, Folio(STAY)+lines
     INSERT ResourceClaim(CHECKOUT_HOLD, active)            ← A commits
   COMMIT                                                    ← B: 23P01 → 409 + alternatives

2. A: PaymentIntent via provider adapter (amount = STAY folio total incl. GST)
      UNIQUE(providerAccountId, providerOrderId)

3. Signals arrive in any order, possibly duplicated:
   (a) browser redirect   → never trusted as proof (D-S01); triggers a provider status lookup
   (b) signed webhook     → WebhookEvent UNIQUE(provider, eventId)
   Both call verifyAndConfirm(intent).

4. verifyAndConfirm — one transaction
   SELECT … FROM "Booking" WHERE id = $1 FOR UPDATE           -- serialises (a)/(b)/sweeper
   verify signature, merchant, currency, amount with the provider (D-S02)
   upsert Receipt(GATEWAY, VERIFIED) UNIQUE(intentId, providerTxnId)
   ReceiptAllocation → STAY folio; post journal (§4) exactly once
   if booking CONFIRMED              → no-op (idempotent)
   if AWAITING_PAYMENT and claim active and paid ≥ STAY total
                                     → claim kind BOOKING, holdExpiresAt NULL,
                                       status CONFIRMED (trigger re-checks full payment),
                                       outbox: guest WhatsApp + owner alert
   if HOLD_EXPIRED (paid late)       → try re-activating the claim
        ├─ succeeds                  → confirm as above
        └─ 23P01                     → status PAYMENT_CONFLICT; money stays recorded;
                                       admin task + alert; NO automatic refund promise (B-S05)
   if amount < STAY total            → PAYMENT_CONFLICT (partial), admin task
   COMMIT

5. Safety nets: the sweeper queries the provider before expiring any hold that has an intent;
   a reconciliation job compares provider transactions (48h) against Receipts;
   unverified browser successes never confirm anything (TEST-03).
```

Offline bookings (phone/WhatsApp/walk-in) use the same path. The manager creates a `MANUAL_HOLD` (≤24h) and records an offline `Receipt` with a reference and attachment. **A different authorised person verifies it** (guests and the person who entered it can't). Confirmation then runs through the same gate (B-S04, D-S03).

---

## 3. Booking lifecycle

Enquiries and quotes have their own state machines (Enquiry: `NEW → CONTACTED → QUALIFIED → QUOTED → AWAITING_DECISION → WON | LOST | EXPIRED`; Quote: `DRAFT → SENT → ACCEPTED | EXPIRED | SUPERSEDED | WITHDRAWN`). A **Booking** starts when inventory is claimed:

```
 Enquiry ─► Quote ─► [ HELD (manual ≤24h) | AWAITING_PAYMENT (web) ] ─► CONFIRMED ─► PRE_ARRIVAL ─► CHECKED_IN ─► CHECKED_OUT ─► CLOSED
                              │                      │                        │  │                   │
                              ▼                      ▼                        │  └─ same-day: auto ──┘
                        HOLD_EXPIRED ──(paid late, free)──► CONFIRMED          ▼
                              └──(paid late, taken)──► PAYMENT_CONFLICT     CANCELLED        NO_SHOW ──► CLOSED
```

Payment, housekeeping readiness, refund and channel-sync status are **separate fields** (B-S03). For example, `paymentState = PAID` is never inferred from an external calendar.

**PRE_ARRIVAL is kept** from your original list (the spec dropped it). It's the trigger for the pre-arrival form, meal choices and the arrival board (Q32).

| # | From → To | Trigger | Guards | Effects | Notifications |
|---|---|---|---|---|---|
| T1 | ∅ → HELD | Manager/admin "hold" | Role; ≤24h; reason + contact; claims succeed | MANUAL_HOLD claims; payment link (if gateway live) | Guest (WhatsApp): quote + pay link + hold expiry [P template] |
| T2 | ∅ → AWAITING_PAYMENT | Website checkout | Instant-book product; claims succeed | CHECKOUT_HOLD claims; PaymentIntent | none |
| T3 | Request-to-book | Guest request on non-instant product (B7 [C]) | — | Enquiry + sales task + quote; **no claim** until HELD | Manager: in-app task; Guest: acknowledgement |
| T4 | HELD / AWAITING_PAYMENT → CONFIRMED | Verified receipts ≥ STAY folio total | **Fully paid** (DB trigger); approved price/policy snapshot; permission | Claims → BOOKING; receipt no.; MealService rows; stay-over + turnover tasks scheduled; channel export updated | Guest: confirmation + receipt (WhatsApp). Owner: alert (F3). Daily digest line |
| T5 | HELD / AWAITING_PAYMENT → HOLD_EXPIRED | Sweeper after expiry (provider checked first) | No verified receipt | Claims released; coupon released | Manual hold: guest "hold lapsed" + manager in-app |
| T6 | HOLD_EXPIRED → CONFIRMED / PAYMENT_CONFLICT | Late verified payment | Re-claim succeeds / fails | As T4 / admin task, money recorded, no auto-refund | As T4 / admin alert |
| T7 | CONFIRMED → PRE_ARRIVAL | Job at T−3 days 10:00 (or immediately if arriving sooner) | — | Pre-arrival link; meal-choice deadline | Guest: pre-arrival form, directions, house rules, meal selection |
| T8 | PRE_ARRIVAL → CHECKED_IN | Caretaker "check in" | Today ≥ arrival; unit READY (inspection passed, E-S03); ID requirement per approved policy (DEC-05 gate); paid | Actual time, operator, acknowledgements; ID deletion date set; foreign-guest compliance task if tagged (Q11) | Guest: check-in guide (Wi-Fi, meal times, caretaker number, portal link) |
| T9 | CHECKED_IN → CHECKED_OUT | Caretaker/manager "check out" | EXTRAS folio settled or approved exception; key returned | Invoice issued (if tax profile approved); turnover task; unit DIRTY; damage reports recorded **without** auto-charge (B-S12); early departure recorded, **no refund** (B9 [C]); unused nights released only on explicit authorisation | Guest: thank-you + invoice + feedback invite (T+1) |
| T10 | CHECKED_OUT → CLOSED | Job/manager | Extras paid, invoice issued, no open conflicts | Contact stats | none |
| T11 | HELD / AWAITING_PAYMENT → CANCELLED | Manager/guest abandons | — | Release | Manual: guest note |
| T12 | CONFIRMED / PRE_ARRIVAL → CANCELLED | Manager/admin | Entitlement computed from snapshot (**preview only until DEC-04**); approval reference | Claims released; refund record created in `REQUESTED` (no auto-submit while gated); credit note when needed; arrival messages suppressed (F-S06) | Guest: cancellation acknowledgement (refund wording only from approved policy). Owner alert |
| T13 | CONFIRMED / PRE_ARRIVAL → NO_SHOW | Job flags day after arrival 12:00; manager confirms | Not checked in | **Full advance retained** (B10 [C]); release of remaining nights per approved policy (Q16) | Owner alert; guest notice [P] |
| T14 | NO_SHOW / CANCELLED → CLOSED | Money settled | — | — | — |
| U1 | Undo check-in / check-out (≤2h) | Manager | No invoice issued | Reverses side effects, audited | — |

**Gated until approved:** guest self-cancel (D8), automatic refund submission (D5/D6), vouchers (D5), security deposits (D7), unpaid owner override (DEC-01), child-rate rules (DEC-09), ID-count enforcement (DEC-05), live tax invoices (DEC-02/03).

**Owner/admin alerts (F3 [C]):** every booking, verified payment and approved expense appears in an in-app feed immediately. Email goes as an hourly roll-up when there's activity [P], plus the **end-of-day digest** (DASH-08) at a configurable cutoff [P 21:30]. Guests get WhatsApp only. If WhatsApp fails, the message lands on an exception list for manual follow-up, not an email fallback (F2 [C], F-S06).

---

## 4. Money flow (cash basis, every rupee traceable)

### 4.1 Principles
1. **Cash-basis revenue [C1].** Revenue is recognised when a receipt is **verified**, not at booking, stay or checkout. With 100% prepayment, a booking paid in December for a February stay is December revenue. Stay-date KPIs (occupancy, ADR, RevPAR) are a separate report with its basis printed on it (G-S09).
2. **Three distinct events, never merged:** *receipt* (money in), *tax liability* (per the approved tax-point rule) and *invoice* (GST document). This is how DEC-03 can be settled later without double-collecting tax (TEST-12).
3. **Transfers are never income or expense:** cash handovers, bank deposits, gateway settlements, reimbursements and payroll payments only move balances (G-S03).
4. **Every journal line carries a property dimension** (null = shared/unallocated), plus booking/vendor/staff tags for drill-down.

### 4.2 The chain

```
Enquiry → Quote (versioned, snapshot) → Booking ─┬─ Folio STAY (prepaid)    ─┐
                                                 └─ Folio EXTRAS (checkout) ─┤
Receipt (gateway / cash / UPI / bank) ── verified ──► ReceiptAllocation ──────┘
   │                                         └──► JournalEntry (revenue + GST per profile)
   ├─► Settlement (gateway / channel payout) ──► JournalEntry (clearing → bank, fees)
   └─► Refund (state machine, gated) ──────────► JournalEntry (contra-revenue, GST reversal) + Credit note
Invoice (at checkout: STAY + EXTRAS, less receipts already taxed) — posts nothing if tax was posted at receipt
Expense (on-the-spot / bill) ─► JournalEntry   Disbursement (pay bill / reimburse / payroll) ─► JournalEntry
CashHandover / Transfer ─► JournalEntry (account to account)
JournalLine ─► LedgerAccount ─► v_account_balance ─► mv_pnl_cash_monthly ─► Google Sheets mirror
```

Drill-down path: **Sheet row / P&L figure → account → journal lines (property, booking, vendor, staff) → `sourceType/sourceId` → Receipt (UTR/attachment/verifier) or Expense (bill photo/spender/approver) → Booking → Quote inputs.** `UNIQUE(organizationId, sourceType, sourceId)` on JournalEntry means a document can't be posted twice.

### 4.3 Default chart of accounts (per legal entity; editable; seeded)

| Code | Account | Subtype | Sheets group |
|---|---|---|---|
| 1010 | Cash — Admin | CASH | Cash book |
| 1011+ | Cash — <custodian> (one per caretaker/manager who holds cash) | CASH | Cash book |
| 1020 | Bank — Current A/c | BANK | Bank |
| 1030 | Gateway Clearing — <provider> | GATEWAY_CLEARING | Bank |
| 1040 | Channel Receivable — <OTA> | CHANNEL_RECEIVABLE | — |
| 1050 | Guest Receivable (extras unpaid at checkout) | GUEST_RECEIVABLE | — |
| 1060 | Supplier Advances | SUPPLIER_ADVANCE | — |
| 1070 | Staff Advances | STAFF_ADVANCE | — |
| 1080 | GST Input (only if ITC enabled) | INPUT_TAX | — |
| 1090 | TDS/TCS Receivable | WITHHOLDING_RECEIVABLE | — |
| 1500 / 1590 | Fixed Assets / Accumulated Depreciation | FIXED_ASSET / ACCUM_DEP | Capex |
| 2010 / 2011 / 2012 | Output CGST / SGST / IGST | OUTPUT_TAX | Tax |
| 2015 | GST on Receipts — Pending Tax-Point Rule | TAX_SUSPENSE | Tax |
| 2020 | Security Deposits Held (gated) | SECURITY_DEPOSIT | — |
| 2030 | Accounts Payable — Vendors | ACCOUNTS_PAYABLE | Payables |
| 2040 | Staff Payable (reimbursements) | STAFF_PAYABLE | Payables |
| 2050 | Salaries Payable | SALARY_PAYABLE | Payroll |
| 2060 | Loans | LOAN | Interest/cost of capital |
| 3010 / 3020 | Owner Capital / Drawings (UI deferred, G4) | CAPITAL / DRAWINGS | — |
| 4010 | Accommodation Receipts | ACCOMMODATION_REVENUE | Income |
| 4020 | Event Receipts | EVENT_REVENUE | Income |
| 4030 | Meals & À-la-carte | FOOD_REVENUE | Income |
| 4040 | Extras & Add-ons | OTHER_REVENUE | Income |
| 4050 | Cancellation & No-show Retained | OTHER_REVENUE | Income |
| 4090 | Refunds (contra) | CONTRA_REVENUE | Income |
| 5010 | Kitchen Ingredients | DIRECT_COST · variable | Kitchen |
| 5015 | Farm-to-Kitchen Produce | DIRECT_COST · variable | Farm-to-kitchen |
| 5020 | Housekeeping & Linen | DIRECT_COST · variable | Upkeep |
| 5030 | Channel Commission | CHANNEL_COMMISSION · variable | Vendors |
| 5040 | Gateway Fees (+ GST on fees when ITC is off) | GATEWAY_FEES · variable | Vendors |
| 5050 | Petrol / Fuel | OPERATING_EXPENSE · variable | Petrol/fuel |
| 6010 | Staff Salaries | STAFF_COST · fixed | Staff |
| 6015 | Chef Salaries | STAFF_COST · fixed | Chefs |
| 6020 | Casual Labour | STAFF_COST · variable | Casual labour |
| 6030 | Utilities (power, water, gas, internet) | OPERATING_EXPENSE · fixed | Fixed |
| 6040 | Repairs, Maintenance & AMCs | OPERATING_EXPENSE · variable | Upkeep |
| 6050 | Vendor Services | OPERATING_EXPENSE · variable | Vendors |
| 6060 | Restaurant / Dining Costs | OPERATING_EXPENSE · variable | Restaurant |
| 6070 | Software, Marketing, Insurance, Rent | OPERATING_EXPENSE · fixed | Fixed |
| 7010 | Depreciation | DEPRECIATION · fixed | Depreciation |
| 7020 | Interest / Cost of Capital | INTEREST · fixed | Interest |

### 4.4 Posting rules (worked control cases from G-S03 included)

Amounts are illustrations of the mechanics, not tax or fee policy.

| # | Event | Journal (Dr / Cr) | Source |
|---|---|---|---|
| M1 | Quote, hold, enquiry | — nothing — | — |
| M2 | **Gateway receipt verified** ₹10,500 for a ₹10,000 + 5% stay | Dr 1030 Clearing 10,500 / Cr 4010 Accommodation 10,000 / Cr 2010+2011 GST 500 *(or Cr 2015 Suspense 500 while DEC-03 is UNDECIDED)* | Receipt |
| M3 | **G-S03 (1): guest pays ₹20,000 cash to caretaker** | Dr 1011 Cash–Caretaker 20,000 / Cr 4010 (taxable split) / Cr GST or 2015 | Receipt (entered by caretaker, verified by manager/admin) |
| M4 | **G-S03 (2): caretaker hands ₹20,000 to admin (weekly, E6)** | Dr 1010 Cash–Admin / Cr 1011 Cash–Caretaker. **No revenue** | CashHandover (both acknowledge; variance → exception) |
| M5 | **G-S03 (3): caretaker spends ₹1,000 business cash on vegetables** | Dr 5010 Kitchen Ingredients / Cr 1011 Cash–Caretaker, **plus** a stock receipt (quantity + cost) in the inventory sub-ledger, not a second expense | Expense + GoodsReceipt (linked once) |
| M6 | **G-S03 (4): manager buys ₹1,000 with personal money** | Dr 5010 / Cr 2040 Staff Payable. Reimbursement later: Dr 2040 / Cr 1010 or 1020. Never a second expense | Expense(STAFF_PERSONAL) + Disbursement(REIMBURSEMENT) |
| M7 | **G-S03 (5): gateway settles ₹10,000 gross, ₹200 fee** | Dr 1020 Bank 9,800 + Dr 5040 Fees 200 / Cr 1030 Clearing 10,000. The settlement is never revenue | Settlement (matched to receipts) |
| M8 | Extras at checkout paid by UPI | Dr 1020 / Cr 4030/4040 / Cr GST | Receipt → EXTRAS folio |
| M9 | Extras unpaid at checkout (approved exception) | No entry on cash basis; shown as a memo receivable on dashboards; revenue posts when paid | FolioLine (open) |
| M10 | Refund (after DEC-04 approval) | Dr 4090 Refunds + Dr GST (via credit note) / Cr 1030 or 1020 | Refund + Credit note |
| M11 | Cancellation, retained amount | Reclass Dr 4010 / Cr 4050 (already taxed at the room slab, C6 [C]) | CANCELLATION_RECLASS |
| M12 | No-show (advance retained, B10) | Reclass Dr 4010 / Cr 4050 | CANCELLATION_RECLASS |
| M13 | Channel payout (OTA collected the guest's money) | On payout: Dr 1020 Bank (net) + Dr 5030 Commission + Dr 1090 TDS/TCS / Cr 4010 (gross) / Cr GST per profile | Settlement(CHANNEL) — Q19 |
| M13b | Travel-agent commission (C12) | Dr 5030 Commission / Cr 2030 Payable (linked to the booking) → paid via Disbursement. No agent portal in v1 | Expense |
| M14 | Supplier advance → bill arrives | Dr 1060 / Cr Bank → then Dr Expense / Cr 2030 → allocate Dr 2030 / Cr 1060 | Disbursement + Expense |
| M15 | Bill on credit → paid | Dr Expense / Cr 2030 → Dr 2030 / Cr Bank | Expense + Disbursement |
| M16 | Recurring bill forecast | **No entry** (forecast only). The actual bill replaces it on dashboards (TEST-10) | RecurringOccurrence |
| M17 | Payroll approved → paid | Dr 6010/6015 / Cr 2050 (advances recovered: Cr 1070) → Dr 2050 / Cr Bank/Cash | PayrollPeriod + Disbursement |
| M18 | Capital purchase (generator) | Dr 1500 Fixed Assets / Cr Bank. **Not P&L**; depreciation monthly Dr 7010 / Cr 1590 if configured | Expense(isCapital) + DEPRECIATION |
| M19 | Loan interest | Dr 7020 / Cr Bank; principal Dr 2060 / Cr Bank (not P&L) | Disbursement |
| M20 | Bank deposit of admin cash | Dr 1020 / Cr 1010 | Transfer |
| M21 | Opening balances (go-live) | Each balance-sheet account vs 3010, admin-signed | OPENING_BALANCE |
| M22 | Any correction | Reversal (`reversesId`) + new entry, both dated and audited | REVERSAL |

**Tax handling while DEC-03 is open.** Every verified receipt splits the taxable value and the GST from the accepted quote/folio lines (prices are +GST, C2), so revenue is never overstated. The GST goes to `2015 Suspense` until the tax profile's `taxPointRule` is approved. Once it is, one reclass moves it to output GST under the approved rule. The invoice at checkout lists the receipts already applied (`InvoiceReceiptLink`) and **never posts tax a second time**.

**Kitchen stock, proposed default (Q21).** On cash basis, purchases are expensed when paid (M5). Stock quantities and costs are kept in a sub-ledger (`StockMovement`) that drives *consumed food cost* and **cost per person per meal** (E-S12). Dashboards show both "kitchen spend (cash)" and "food cost consumed", labelled, as the spec requires.

### 4.5 Cost per person per meal (E5 [C], E-S12)

```
ingredient cost for a meal service = Σ (consumption movements linked to that MealService) at batch cost
cost per serving                   = ingredient cost / actualServings     (null when servings = 0 → "unavailable")
fully loaded (optional)            = + allocated fuel/gas + kitchen labour for that day, by approved rule
```
Waste, staff meals and vendor meals are separate populations, so guest cost isn't distorted. Recipe-expected usage vs actual issues is reported as variance. Farm produce is valued by an explicit policy (Q21b), never an invented price.

### 4.6 Reports, Sheets mirror, controls
- **Reports (G-S08):** cash-basis P&L by month / property / category; cash-flow statement; trial balance; cash book per custodian; bank book; receivables (extras); payables ageing; settlement board; tax workings (marked "for review"); payroll cost; meal cost; asset & depreciation schedule; budget vs actual; forward 30-day spend.
- **Google Sheets (G2 [C], G-S11/12):** one spreadsheet per legal entity [P]. Tabs: *Read me · P&L monthly · Property P&L · Receipts · Expenses (by category: vendors, kitchen, upkeep, casual labour, staff, chefs, petrol/fuel, farm-to-kitchen, restaurant) · Fixed vs Variable · Depreciation & Interest · Cash book · Bank reconciliation · Payables · Next 30 days · Payroll summary (restricted, opt-in) · Inventory costs · Exceptions*. Rows are upserted by stable source id with a revision number. Sheet edits never flow back into the ledger. A failed sync shows as a red tile and can be replayed without duplicate rows.
- **Nightly reconciliation (alerts + dashboard tile):** journals balanced (DB-enforced); every VERIFIED receipt and APPROVED/PAID expense has a journal; gateway clearing = verified − refunded − settled; expected cash per custodian = opening + receipts + transfers in − expenses − transfers out (E-S14); no forecast counted alongside its actual; property allocations sum to source; negative stock and stale clearing balances flagged.
- **Month-end close (G-S13):** checklist → lock period per legal entity → reopen needs admin, a reason and an audit entry.

---

## 5. Routes & permissions

### 5.1 Route map

**Public** — `/` · `/stay`, `/stay/[product]` · `/events` (day events, B13) · `/dining` · `/gallery` · `/reviews` · `/faq` · `/policies/[kind]` (APPROVED versions only) · `/enquire` · `/book` (search) · `/book/checkout/[bookingId]` · `/book/confirmation/[code]` · `/q/[quoteToken]` · `/feedback/[token]`
**Public API** — `GET /api/availability` · `POST /api/quote` · `POST /api/checkout/hold` · `POST /api/payments/[provider]/return` · `POST /api/webhooks/[provider]` · `POST /api/webhooks/whatsapp` · `POST /api/enquiry` · `GET /api/ical/[exportToken].ics` · `GET /api/health`

**/guest** (OTP, scoped to own bookings) — `/guest/login` · `/guest` · `/guest/b/[code]` · `…/pre-arrival` · `…/meals` · `…/order` · `…/extras` (folio + pay) · `…/invoice` · `…/messages` · `…/feedback` · `/guest/privacy` (consents, data export/delete request)

**/staff** (PWA, offline-capable, EN/HI/local, big touch targets — shared by all staff roles)
`/staff` (my day) · `/staff/attendance` (sign in/out: geofence + rotating QR + selfie; work photos at sign-out) · `/staff/tasks`, `/staff/tasks/[id]` (checklist, evidence, submit) · `/staff/expenses/new` (on-the-spot: who, what, amount, mode, custodian, photo) · `/staff/cash` (my cash book, start handover) · `/staff/requests` (leave, missed punch, overtime) · `/staff/issues/new`

**/staff/caretaker** — `/` (arrivals / in-house / departures, unit readiness) · `/arrivals/[code]` (check-in, primary-guest IDs, guest list, foreign-national tag) · `/departures/[code]` (extras, collect, damages report, key return) · `/in-house/[code]` (requests, add extras from list, place food order) · `/receipts/new` (cash/UPI entry, awaits verification) · `/rooms` (dirty → cleaning → inspection → ready)

**/staff/kitchen** — `/` (today's meal board: meal × diet × allergy, guest/staff/vendor) · `/orders` (à la carte queue) · `/week` (next 7 days) · `/menu`, `/recipes` · `/stock` (on hand, low stock) · `/stock/receive` (goods receipt) · `/stock/issue` · `/stock/waste` · `/stock/count` · `/requisitions`

**/manager** — `/manager` (today, approvals, exceptions) · `/bookings/next-30` (DASH-01) · `/availability` (DASH-02, date-interest drill-down) · `/calendar` · `/bookings/new`, `/bookings/[code]` · `/enquiries`, `/enquiries/board` · `/contacts`, `/contacts/[id]` · `/quotes/[id]` · `/receipts/verify` · `/channels` (feed health; approvals are admin-only) · `/tasks`, `/tasks/templates` · `/qa` (verify submitted work) · `/maintenance` (DASH-06), `/assets`, `/work-orders/[id]` · `/purchasing` · `/expenses/approve` · `/spend/next-30` (DASH-03) · `/work/last-30` (DASH-05) · `/attendance/review` · `/reviews/triage` · `/messages`

**/admin** — `/admin` (owner cockpit: DASH-01…08) · `/admin/books` (DASH-04: balances, P&L, trial balance, cash/bank books, unreconciled, tax pending review, month-end) · `/admin/receipts` · `/admin/settlements` · `/admin/bank-recon` · `/admin/handovers` · `/admin/payroll` · `/admin/portfolio` (DASH-07) · `/admin/channels/approvals` · `/admin/reviews/publish` · `/admin/rates`, `/admin/rate-plans`, `/admin/seasons`, `/admin/pricing-rules`, `/admin/meal-plans`, `/admin/age-bands`, `/admin/coupons` · `/admin/tax-profiles` · `/admin/policies` · `/admin/property` (wizard + readiness), `/admin/units`, `/admin/products` · `/admin/content` · `/admin/roles`, `/admin/staff` · `/admin/templates`, `/admin/automations` · `/admin/imports` · `/admin/exports` (Sheets) · `/admin/decisions` (register + gates) · `/admin/integrations` · `/admin/privacy` · `/admin/audit` · `/admin/entities`

**/platform** (SaaS operator, Phase 3) — tenant onboarding, plans/entitlements, suspension, time-limited support access requests. Never reads guest IDs.

### 5.2 Permission matrix (default role templates; editable per organisation, A2)

✓ allowed · **own** = own records · **lim** = limited (note) · — = no. Every permission is checked server-side (A-S03, H-S03).

| Action | Guest | Housekeeping / Caretaker | Kitchen / Chef | Manager | Owner / Admin |
|---|---|---|---|---|---|
| Browse, search, book & pay online | ✓ | — | — | — | — |
| Own booking portal, pre-arrival, meals, extras, feedback | own | — | — | — | — |
| Next-30-days bookings board | — | lim¹ | lim² | ✓ | ✓ |
| Availability + date-interest board with phone numbers | — | — | — | ✓ | ✓ |
| Enquiries, quotes, payment links | — | — | — | ✓ | ✓ |
| Manual hold (≤24h) | — | — | — | ✓ | ✓ |
| Enter offline receipt | — | ✓ | — | ✓ | ✓ |
| Verify offline receipt (never one's own entry) | — | — | — | ✓³ | ✓ |
| Confirm booking without full payment | — | — | — | — | —⁴ |
| Approve channel (OTA) reservation | — | — | — | — | ✓ |
| Check-in / check-out | — | ✓ | — | ✓ | ✓ |
| Capture IDs / view ID images | — | capture | — | view during stay | view |
| Discounts | — | — | — | ≤10% | ≤30% (events ≤25%)⁵ |
| Cancel booking; refund within policy | — | — | — | gated⁶ | gated⁶ |
| Refund above policy | — | — | — | — | gated⁶ |
| Daily rate grid within floor/ceiling | — | — | — | ✓ | ✓ |
| Rate plans, pricing rules, tax profiles, policies | — | — | — | — | ✓ |
| Do tasks, upload evidence | — | ✓ | ✓ | ✓ | ✓ |
| Assign tasks, QA-approve work | — | — | — | ✓ | ✓ |
| Task templates & checklists | — | — | — | ✓ | ✓ |
| Report issue / raise work order | — | ✓ | ✓ | ✓ | ✓ |
| Approve work-order spend | — | — | — | ≤ limit | ✓ |
| Meal board, kitchen orders, recipes | — | place orders | ✓ | ✓ | ✓ |
| Stock receive / issue / waste / count | — | receive | ✓ | ✓ | ✓ |
| Approve stock count variance | — | — | — | ✓ | ✓ |
| Purchase requisition / approve | request | request | request | approve ≤ limit | ✓ |
| On-the-spot expense entry | — | ✓ | ✓ | ✓ | ✓ |
| Approve expense | — | — | — | ≤ limit | ✓ |
| Own cash book; start handover | — | ✓ | ✓ | ✓ | ✓ |
| Acknowledge cash handover | — | — | — | — | ✓ (E6: to admin) |
| Sign in / out (attendance) | — | ✓ | ✓ | ✓ | ✓ |
| Review attendance exceptions | — | — | — | ✓ | ✓ |
| Payroll (preview → approve → lock → pay) | — | — | — | — | ✓ |
| **Books** (ledger, balances, P&L, bank, tax workings, period lock) | — | — | — | — | ✓ (A4: admin only) |
| Exports (Sheets, CSV) & imports | — | — | — | — | ✓ (audited) |
| Contacts with phone numbers | — | lim¹ | — | ✓ | ✓ |
| Reviews: triage → improvement tasks | — | — | — | ✓ | ✓ |
| Reviews: publish on website | — | — | — | — | ✓ (F5) |
| Templates, automations, pause sends | — | — | — | — | ✓ |
| Roles, staff, PIN resets, integrations, decisions, audit | — | — | — | — | ✓ |

¹ Arrivals/in-house in the next 48h: name, phone, unit, pax, ETA, requests; no money beyond the amount to collect · ² Counts, diets and allergies only; no names beyond the unit, no money · ³ Configurable; off for the manager who entered it · ⁴ DEC-01 unresolved; no bypass is built in R1 · ⁵ Stricter event cap applies to events; no stacking past either cap (DEC-09) · ⁶ Disabled until the cancellation/refund policy is signed (DEC-04); preview calculation only.

---

## 6. Build order, timeline & folder structure

### 6.1 Timeline

Your target: **build complete 10 Dec → 21-day test window 11–31 Dec → go-live 1 Jan 2027** (G1). Today is 18 Nov, so the build window is 22 calendar days.

Everything in §1, fully tested, does not fit in 22 days. The spec's own rule (91) is to protect the test window and phase modules explicitly rather than cut financial controls. I propose three releases. **Every module stays in scope**; only the order changes.

| Release | Target | Contents | Spec phase |
|---|---|---|---|
| **R1 — Run the farm** | Build by **10 Dec**, test 11–31 Dec, **live 1 Jan** | Tenancy/roles/PIN+TOTP/audit/decision gates · units, products, claims with 2h buffer · manual holds · iCal import as protective blocks + admin approval, iCal export · pricing from the rate card, quotes, +GST, discount caps · booking lifecycle with the full-payment gate · offline receipts + verification · **one gateway** via the adapter (if the merchant account is live by ~1 Dec, else R1.5) · STAY/EXTRAS folios, checkout, invoices (live only if the tax profile is approved) · cash-basis ledger: receipts, on-the-spot expenses, staff reimbursements, custodian cash books, weekly handover, bank, gateway clearing · caretaker panel (arrivals, check-in/out, primary IDs + 120-day deletion, turnover + stay-over tasks with photos and QA) · kitchen meal board + à-la-carte orders to folio · CRM contacts/enquiries + **import 1,500 + 1,000** · date-interest board · WhatsApp templates (if provider/templates approved) · end-of-day digest email + owner alerts · **DASH-01, 02, 04, 08**, basic DASH-03 · Sheets mirror (Receipts, Expenses, Cash book, P&L monthly) · staff UI in English + Hindi | Phase 0 + 1 |
| **R1.5 — Direct online booking** | ~15 Jan, or inside R1 if the gateway is live early | Public site + booking engine + guest portal (needs gateway, approved policies, domain) | Phase 1 |
| **R2 — Run the back-of-house** | Feb 2027 | Full kitchen inventory: stock items, batches, recipes, purchasing, goods receipts, counts, **cost per person per meal** · recurring checklists weekly → yearly · asset register, AMCs, work orders, **DASH-05/06** · **attendance** (geofence + QR + selfie + review) · **payroll** · recurring expense forecasts (full DASH-03) · bank statement import & matching · settlement board · reviews publication flow · local-language staff UI · full Sheets tabs | Phase 2 |
| **R3 — Sell it** | Q2 2027 | SaaS onboarding wizard, plans/entitlements, suspension/offboarding, support-access grants, multi-property roll-up with allocation rules (**DASH-07**), owner capital/drawings UI (G4), vouchers/deposits if approved; marketing stays deferred (F6) | Phase 3 |

If you need any R2 item on 1 Jan (attendance and payroll are the likeliest), tell me which one in Q1. Something else moves out, or the date moves; testing isn't cut.

**External lead times that can block R1** (they start now, in parallel with the build): payment gateway merchant KYC and live keys; WhatsApp provider onboarding and Meta template approvals; GST registration (Q4); domain DNS; rate card PDF; policies PDF; import files; opening balances as at 31 Dec; staff list with roles.

### 6.2 R1 build sequence (each step ends with its invariant tests green)

| Days | Step | Proves |
|---|---|---|
| 1–3 | Foundations: repo, CI, Postgres (Mumbai), Prisma + `sql/`, tenancy extension + RLS, auth (PIN/password/TOTP), roles, audit, decision register, idempotency, i18n scaffold, seed (FarmFete org, entity, property, 3 units + Entire Farm, roles, chart of accounts) | TEST-01 isolation; RLS bypass tests |
| 4–6 | Inventory: products, claims, buffer, holds, sweeper, blocks, iCal import/export | TEST-02/03 races (50 parallel attempts → 1 winner; Entire Farm vs unit) |
| 6–8 | Pricing & quotes from the rate card; tax profile engine (sandbox) | Golden-file price tests; quote reproducible from snapshot |
| 8–11 | Bookings, folios, receipts, verification, gateway adapter, ledger posting, invoices (gated) | TEST-04 replay; G-S03 cases 1–5; confirmation gate |
| 11–14 | Caretaker + kitchen panels, tasks with evidence + QA, offline queue, on-the-spot expenses, cash handover | TEST-05/07; offline resubmission creates no duplicate |
| 14–17 | CRM + imports, WhatsApp adapter + templates, digest, owner alerts | TEST-15; no double sends after a worker restart |
| 17–20 | Dashboards DASH-01/02/03/04/08, Sheets export | Totals reconcile to detail; local-midnight tests (TEST-11) |
| 20–22 | Hardening, backups + restore drill, runbooks, UAT scripts | Release-gate checklist (spec 90) |

### 6.3 Folder structure

```
farmfete/
├── CLAUDE.md                     # conventions (create; none exists yet)
├── PLAN.md
├── prisma.config.ts
├── prisma/
│   ├── schema.dsl.prisma         # compact source (edit this)
│   ├── schema.prisma             # generated + validated (CI checks it's current)
│   ├── migrations/
│   ├── sql/                      # 010_inventory … 070_views
│   └── seed/                     # FarmFete config fixtures, clearly marked placeholders
├── tools/gen-schema.py
├── src/
│   ├── app/
│   │   ├── (public)/  guest/  staff/  staff/caretaker/  staff/kitchen/
│   │   ├── manager/  admin/  platform/  api/
│   ├── modules/
│   │   ├── tenancy/ access/ decisions/ content/ inventory/ channels/ pricing/ tax/
│   │   ├── booking/ payments/ folio/ invoicing/ guest-portal/ notifications/
│   │   ├── crm/ imports/ reviews/ tasks/ maintenance/ kitchen/ stock/ purchasing/
│   │   ├── ledger/ expenses/ cash/ reconciliation/ people/ payroll/ reports/ exports/
│   │   └── each: service.ts · repo.ts · schemas.ts · permissions.ts · events.ts · README.md · __tests__/
│   ├── jobs/                     # hold-sweeper, channel-sync, pre-arrival, no-show-flag, task-generator,
│   │                             # id-retention, digest, reconcile, sheets-export, notifications, payroll-preview
│   ├── lib/                      # db+tenancy, money, dates, rbac, audit, outbox, idempotency, i18n, storage
│   ├── offline/                  # PWA service worker, IndexedDB queue, sync/conflict UI
│   └── components/
├── worker/
├── tests/  integration/ (testcontainers Postgres)  e2e/ (Playwright per role)  fixtures/
└── docs/   adr/  runbooks/ (month-end, refund, payment conflict, restore, incident)  uat/
```

Definition of done for every ticket (spec 91): requirement id, A–H reference, [C]/[P]/[O] status, actor, fields, transitions, permissions, validation, failure/retry path, audit, notifications, ledger/resource effects, and automated tests for the invariant *and* its failure cases.

---

## 7. Open questions

Only what's still open after your answers. Defaults are in brackets; reply with the numbers you want changed.
🔴 = blocks go-live or a core design choice; needed by **25 Nov** to protect the 10 Dec build date. 🟡 = needed during the R1 build. ⚪ = can wait for R2/R3.

### 🔴 Blocking

- **Q1. Release split.** Accept R1 / R1.5 / R2 / R3 in §6.1? Is anything from R2 non-negotiable for 1 Jan? **[Accept as proposed]**
- **Q2. Missing source documents.** Please send **Shivam's rate card PDF** (C10) and **policies PDF** (all of section D). I won't invent rates, and refunds/self-cancel stay disabled until the policies are signed. **[Hard dependency]**
- **Q3. Payment gateway (D1).** Paytm or PhonePe? Is the merchant account active, with whose KYC and which bank account? Test keys by when? **[Whichever is live first; adapter supports both]**
- **Q4. GST registration (C3).** Will the GSTIN be live before 1 Jan? If not, FarmFete can't charge GST at all. What then: prices without GST and a bill of supply until registration? **[System blocks live tax invoices until a GSTIN + approved tax profile exist]**
- **Q5. Tax slab logic (C4, DEC-02).** The answer was "5% on bookings with bundled meals, 18% on bookings without meals". Under the 22 Sep 2025 change, the room rate depends on **value per unit per day**: ≤ ₹7,500 is 5% without ITC, > ₹7,500 is 18% with ITC. Meals don't switch it. So charging 18% on a room-only booking under ₹7,500 looks like over-charging, and bundled meals usually follow the room as a composite supply. Ask the CA to confirm the rule, and whether Entire Farm crosses ₹7,500 per unit per day. **[Engine applies the value-per-unit-day slab; the profile stays IN_REVIEW until signed]**
- **Q6. Tax point (C5, DEC-03).** The answer says "GST on all amounts received in bank". Does that include **cash** receipts (it should, for consistency)? Is output GST posted at receipt, with the invoice at checkout referencing receipts and adding tax only on extras? **[Yes to both; GST sits in a suspense account until the CA signs]**
- **Q7. Invoicing entity from 1 Jan (G6, DEC-07).** Proprietorship or the FarmFete Staycations partnership? Which GSTIN and bank account? **[Proprietorship until the partnership deed and GSTIN exist; the switch is effective-dated, no history rewritten]**
- **Q8. Unpaid override (A3, DEC-01).** The answer says both "no confirmation without payment" and "keep owner-only override". **[R1 has no override. Friends/corporate bookings use a manual hold plus a recorded receipt, or a 100% discount by admin within caps, both audited]**
- **Q9. Online checkout hold time.** **[15 minutes]**
- **Q10. Guest IDs (E1, DEC-05).** One or two IDs per room? Always the primary guest, or two different adults? Does the 120 days run from check-out or from capture? **[Two IDs per room, from two different adults where possible (one adult → one ID, flagged); 120 days from check-out]**
- **Q11. Foreign nationals (E2, DEC-06).** The answer says no Form C and an unchanged check-in. But the Immigration and Foreigners Act, 2025 (in force since 1 Sep 2025) requires any accommodation keeper to report a foreign guest's arrival on Form III (formerly Form C) within 24 hours, and the departure within 24 hours too. Goa reports a ₹50,000 fine per unreported guest. **[Keep check-in unchanged; tagging a foreign national auto-creates an arrival/departure filing task with a 24h deadline; staff file on the portal and record the reference]**
- **Q12. Named human owner (H2, DEC-08).** "Claude maintains it" works for development, but a named person must hold production credentials, approve deployments, receive incident alerts and sign off tax/legal settings. Who? **[You (Jahnavi)]**
- **Q13. Buffer vs 12:30 check-in (B2 + B11).** With 10:30 checkout + 2h buffer = 12:30, early check-in is only possible when the unit was empty the night before, and late checkout pushes the next arrival. Does the buffer also apply to Entire Farm and to day events? **[Yes, everywhere; early/late priced via add-ons once approved]**

### 🟡 Needed during the R1 build

- **Q14. Child ages (C8, DEC-09).** "Under 5 free, 5–10 half, 10+ adult" overlaps at 10. **[0–4 free · 5–9 half · 10+ adult]**
- **Q15. Discount caps.** Event cap 25% vs admin cap 30% (B13, C11). **[Events capped at 25% for everyone; stays 10% manager / 30% admin; no stacking past a cap]**
- **Q16. No-show (B10).** Advance retained. Release the remaining nights for resale? **[Yes, once the manager marks no-show at 12:00 the day after arrival]**
- **Q17. Early departure (B9).** No refund. Release the unused nights? **[Only when the manager authorises]**
- **Q18. Channel bookings (B8).** Block inventory the moment a reservation arrives, before admin approval? **[Yes, as a protective block]**
- **Q19. OTA money & tax.** For Airbnb/Booking.com/MMT/Agoda bookings: revenue at payout (cash basis) at **gross**, with commission and TDS/TCS as separate lines? Who issues the guest's GST invoice? **[Gross at payout; invoice by FarmFete; CA to confirm]**
- **Q20. Cash basis, confirm the effect.** A stay paid in December for February is December revenue; a refund in March reduces March. **[Confirm]**
- **Q21. Kitchen accounting.** (a) Expense purchases when paid and keep stock as a costing sub-ledger, or carry an inventory asset? (b) How should farm-grown produce be valued: zero, a fixed internal price list, or market price? **[(a) Expense when paid + sub-ledger; (b) a fixed internal price list you set]**
- **Q22. Meal-count cutoffs.** **[Breakfast 20:00 the night before · lunch 10:00 · snacks 13:00 · dinner 16:00]**
- **Q23. Local language (A5).** Marathi, or another? **[Marathi, in R2; English + Hindi in R1]**
- **Q24. WhatsApp (F1).** AiSensy or Meta Cloud API? Who owns the Meta Business account? Have you budgeted for the per-message template charges? **[Cloud API through whichever BSP you already broadcast with]**
- **Q25. Owner alerts (F3).** **[In-app feed immediately + hourly email roll-up when there's activity + end-of-day digest at 21:30]**
- **Q26. Review invitations (F5).** Publishing only ≥4★ with admin approval *on your own website* is fine. Google's policy prohibits selectively asking only happy guests for Google reviews (review gating), and Google tightened enforcement in April 2026. **[Every departed guest gets the same feedback link; any Google/OTA prompt goes to all guests or to none]**
- **Q27. Pre-arrival state.** Keep it (your original list had it; the spec dropped it)? **[Keep; triggers at T−3 days]**
- **Q28. Day events (B13).** How are they priced (flat package, per hour, per head)? Setup/cleanup time? Deposit? **[Flat package + per-head meals; setup/cleanup inside the claimed time; no deposit unless approved]**
- **Q29. Import files (F4).** Which format? Does any contact have recorded WhatsApp marketing consent? **[CSV/XLSX; all consent imported as UNKNOWN]**
- **Q30. Opening balances.** As at 31 Dec 2026: cash with each person, bank balance, payables, plus a list of future stays already paid (already revenue under your old books, so they must not be counted again). **[Admin-signed opening journal + an "already received" flag on imported bookings]**
- **Q31. Instinct (F1, H).** What is Instinct exactly, and is anything needed from it beyond WhatsApp connectivity? **[Investigate only; nothing depends on it]**
- **Q32. Sheets.** One spreadsheet per legal entity, shared with whom? Payroll and guest data stay out unless you opt in. **[One per entity, admin-only]**

### ⚪ Can wait (R2/R3)
- **Q33.** Payroll: pay basis per person, salary day, PF/ESI applicability, overtime, advances policy. **[Configured with your CA before the first payroll run]**
- **Q34.** Attendance: geofence radius, shift patterns, weekly offs. Is a fixed tablet showing the rotating QR at the property acceptable? **[150 m; one QR tablet in the office]**
- **Q35.** Shared-cost allocation rule across properties (equal, by unit-nights, custom). **[Unit-nights]**
- **Q36.** Depreciation: method and useful lives, or kept out of this system? **[Straight-line, optional per asset]**
- **Q37.** SaaS: plans, pricing, trial, subscription gateway, suspension policy (H-S14). **[Decide after the FarmFete pilot]**
- **Q38.** Vouchers (D5) and security deposits (D7): enable at all? **[Off]**
- **Q39.** Data residency and budget (H1, H5, H-S13): accept a subprocessor map (database, files, backups, logs, email, WhatsApp) before promising "all data in India", plus a monthly cost sheet against the ₹3,000–6,000 aim, with usage assumptions? **[Yes; both delivered in R1]**

---

### Sources (legal/policy points in §7)
- GST on accommodation from 22 Sep 2025: https://taxguru.in/?p=1001266 · https://cleartax.in/s/impact-of-gst-hospitality-industry
- Foreign-guest reporting under the Immigration and Foreigners Act, 2025: https://www.easternmirrornagaland.com/immigration-act-2025-dimapur-police-direct-24-hour-reporting-of-foreigners-by-hotels-hospitals · https://www.deccanchronicle.com/amp/southern-states/andhra-pradesh/guntur-sp-asks-accommodation-providers-to-register-foreigner-details-online-1992945 · https://navhindtimes.in/?p=449585
- Google review gating: https://www.brightlocal.com/learn/review-management/dos-and-donts/review-platform-guidelines/ · https://kukui.com/google-changed-the-rules-on-reviews

*End of plan v2. Waiting for answers, especially 🔴 Q1–Q13, before writing any code.*
