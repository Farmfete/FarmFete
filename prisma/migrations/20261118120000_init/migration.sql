-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "citext";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- CreateEnum
CREATE TYPE "OrgStatus" AS ENUM ('TRIAL', 'ACTIVE', 'SUSPENDED', 'OFFBOARDING');

-- CreateEnum
CREATE TYPE "EntityType" AS ENUM ('PROPRIETORSHIP', 'PARTNERSHIP', 'LLP', 'PRIVATE_LIMITED', 'OTHER');

-- CreateEnum
CREATE TYPE "BaseRole" AS ENUM ('OWNER_ADMIN', 'MANAGER', 'HOUSEKEEPING', 'KITCHEN', 'CUSTOM');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('INVITED', 'ACTIVE', 'SUSPENDED', 'DEPARTED');

-- CreateEnum
CREATE TYPE "DecisionStatus" AS ENUM ('OPEN', 'PROPOSED', 'APPROVED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "ProductKind" AS ENUM ('STAY', 'DAY_EVENT');

-- CreateEnum
CREATE TYPE "ClaimKind" AS ENUM ('BOOKING', 'MANUAL_HOLD', 'CHECKOUT_HOLD', 'OWNER_BLOCK', 'MAINTENANCE', 'CHANNEL');

-- CreateEnum
CREATE TYPE "Readiness" AS ENUM ('DIRTY', 'CLEANING', 'INSPECTION', 'READY', 'MAINTENANCE_BLOCKED');

-- CreateEnum
CREATE TYPE "ChannelKind" AS ENUM ('DIRECT', 'AIRBNB', 'BOOKING_COM', 'MAKEMYTRIP', 'AGODA', 'FAMILYFARMS', 'OTHER');

-- CreateEnum
CREATE TYPE "ConnectorCapability" AS ENUM ('ICAL', 'API', 'MANUAL');

-- CreateEnum
CREATE TYPE "ChannelReservationStatus" AS ENUM ('RECEIVED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED', 'CONFLICT');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('AWAITING_PAYMENT', 'HELD', 'CONFIRMED', 'PRE_ARRIVAL', 'CHECKED_IN', 'CHECKED_OUT', 'CLOSED', 'HOLD_EXPIRED', 'CANCELLED', 'NO_SHOW', 'PAYMENT_CONFLICT');

-- CreateEnum
CREATE TYPE "PaymentState" AS ENUM ('UNPAID', 'PARTIALLY_PAID', 'PAID', 'OVERPAID', 'REFUND_PENDING');

-- CreateEnum
CREATE TYPE "BookingSource" AS ENUM ('WEBSITE', 'PHONE', 'WHATSAPP', 'WALK_IN', 'REFERRAL', 'AGENT', 'CHANNEL', 'IMPORT');

-- CreateEnum
CREATE TYPE "EnquiryStatus" AS ENUM ('NEW', 'CONTACTED', 'QUALIFIED', 'QUOTED', 'AWAITING_DECISION', 'WON', 'LOST', 'EXPIRED');

-- CreateEnum
CREATE TYPE "QuoteStatus" AS ENUM ('DRAFT', 'SENT', 'ACCEPTED', 'EXPIRED', 'SUPERSEDED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "QuoteLineKind" AS ENUM ('ACCOMMODATION', 'EXTRA_ADULT', 'CHILD', 'MEAL', 'EVENT_FEE', 'ADDON', 'DISCOUNT', 'TAX');

-- CreateEnum
CREATE TYPE "MealType" AS ENUM ('BREAKFAST', 'LUNCH', 'SNACKS', 'DINNER');

-- CreateEnum
CREATE TYPE "DietType" AS ENUM ('VEG', 'NON_VEG', 'JAIN', 'VEGAN', 'EGGETARIAN');

-- CreateEnum
CREATE TYPE "TaxCategory" AS ENUM ('ACCOMMODATION_WITH_MEALS', 'ACCOMMODATION_ROOM_ONLY', 'FOOD', 'EVENT', 'OTHER_SERVICE', 'EXEMPT');

-- CreateEnum
CREATE TYPE "TaxProfileStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'RETIRED');

-- CreateEnum
CREATE TYPE "TaxPointRule" AS ENUM ('UNDECIDED', 'AT_RECEIPT', 'AT_INVOICE');

-- CreateEnum
CREATE TYPE "AddOnUnit" AS ENUM ('PER_STAY', 'PER_NIGHT', 'PER_GUEST', 'PER_GUEST_NIGHT', 'PER_HOUR', 'PER_ITEM');

-- CreateEnum
CREATE TYPE "DiscountType" AS ENUM ('PERCENT', 'FLAT');

-- CreateEnum
CREATE TYPE "PricingRuleKind" AS ENUM ('DEMAND_UPLIFT', 'DEMAND_DISCOUNT', 'LEAD_TIME', 'LENGTH_OF_STAY', 'DAY_OF_WEEK');

-- CreateEnum
CREATE TYPE "PolicyKind" AS ENUM ('CANCELLATION', 'NO_SHOW', 'EARLY_DEPARTURE', 'REFUND', 'HOUSE_RULES', 'ID_CAPTURE', 'CHILD_AGE', 'PET', 'SMOKING', 'EVENT', 'PRIVACY', 'TERMS');

-- CreateEnum
CREATE TYPE "PolicyStatus" AS ENUM ('DRAFT', 'PROPOSED', 'APPROVED', 'RETIRED');

-- CreateEnum
CREATE TYPE "FolioKind" AS ENUM ('STAY', 'EXTRAS');

-- CreateEnum
CREATE TYPE "FolioLineKind" AS ENUM ('ACCOMMODATION', 'EXTRA_GUEST', 'MEAL', 'ALA_CARTE', 'ADDON', 'EVENT', 'DAMAGE', 'LATE_CHECKOUT', 'EARLY_CHECKIN', 'CANCELLATION_FEE', 'DISCOUNT', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "PaymentProvider" AS ENUM ('PAYTM', 'PHONEPE', 'RAZORPAY', 'MANUAL');

-- CreateEnum
CREATE TYPE "IntentStatus" AS ENUM ('CREATED', 'PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReceiptMethod" AS ENUM ('GATEWAY', 'CASH', 'UPI_TO_BANK', 'BANK_TRANSFER', 'CARD_POS', 'CHEQUE', 'CHANNEL_PAYOUT');

-- CreateEnum
CREATE TYPE "ReceiptPurpose" AS ENUM ('STAY', 'EXTRAS', 'EVENT', 'SECURITY_DEPOSIT', 'OTHER');

-- CreateEnum
CREATE TYPE "ReceiptStatus" AS ENUM ('PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'REVERSED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('REQUESTED', 'CALCULATED', 'APPROVAL_REQUIRED', 'APPROVED', 'SUBMITTED', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'RECONCILIATION_NEEDED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SettlementKind" AS ENUM ('GATEWAY', 'CHANNEL');

-- CreateEnum
CREATE TYPE "SettlementStatus" AS ENUM ('EXPECTED', 'RECEIVED', 'MATCHED', 'EXCEPTION');

-- CreateEnum
CREATE TYPE "InvoiceKind" AS ENUM ('TAX_INVOICE', 'CREDIT_NOTE', 'RECEIPT_VOUCHER', 'REFUND_VOUCHER', 'BILL_OF_SUPPLY');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'VOIDED');

-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE');

-- CreateEnum
CREATE TYPE "AccountSubtype" AS ENUM ('CASH', 'BANK', 'GATEWAY_CLEARING', 'CHANNEL_RECEIVABLE', 'GUEST_RECEIVABLE', 'SUPPLIER_ADVANCE', 'STAFF_ADVANCE', 'INPUT_TAX', 'WITHHOLDING_RECEIVABLE', 'FIXED_ASSET', 'ACCUMULATED_DEPRECIATION', 'OTHER_ASSET', 'OUTPUT_TAX', 'TAX_SUSPENSE', 'SECURITY_DEPOSIT', 'ACCOUNTS_PAYABLE', 'STAFF_PAYABLE', 'SALARY_PAYABLE', 'VOUCHER_LIABILITY', 'LOAN', 'OTHER_LIABILITY', 'CAPITAL', 'DRAWINGS', 'RETAINED_EARNINGS', 'ACCOMMODATION_REVENUE', 'EVENT_REVENUE', 'FOOD_REVENUE', 'OTHER_REVENUE', 'CONTRA_REVENUE', 'DIRECT_COST', 'STAFF_COST', 'OPERATING_EXPENSE', 'CHANNEL_COMMISSION', 'GATEWAY_FEES', 'DEPRECIATION', 'INTEREST');

-- CreateEnum
CREATE TYPE "CostBehaviour" AS ENUM ('FIXED', 'VARIABLE', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "JournalSource" AS ENUM ('RECEIPT', 'RECEIPT_REVERSAL', 'REFUND', 'SETTLEMENT', 'INVOICE', 'CREDIT_NOTE', 'CANCELLATION_RECLASS', 'EXPENSE', 'DISBURSEMENT', 'CASH_HANDOVER', 'TRANSFER', 'PAYROLL', 'DEPRECIATION', 'OPENING_BALANCE', 'MANUAL', 'REVERSAL');

-- CreateEnum
CREATE TYPE "PeriodStatus" AS ENUM ('OPEN', 'CLOSING', 'LOCKED');

-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'NEEDS_EVIDENCE', 'APPROVED', 'REJECTED', 'PARTIALLY_PAID', 'PAID', 'RECONCILED', 'VOID');

-- CreateEnum
CREATE TYPE "FundingSource" AS ENUM ('CASH_CUSTODY', 'BANK', 'STAFF_PERSONAL', 'ON_CREDIT', 'SUPPLIER_ADVANCE');

-- CreateEnum
CREATE TYPE "DisbursementPurpose" AS ENUM ('EXPENSE_PAYMENT', 'SUPPLIER_ADVANCE', 'REIMBURSEMENT', 'PAYROLL', 'STAFF_ADVANCE', 'OTHER');

-- CreateEnum
CREATE TYPE "AllocationMethod" AS ENUM ('DIRECT', 'EQUAL', 'UNIT_NIGHTS', 'CUSTOM_WEIGHTS');

-- CreateEnum
CREATE TYPE "OccurrenceStatus" AS ENUM ('FORECAST', 'COMMITTED', 'ACTUALISED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "HandoverStatus" AS ENUM ('INITIATED', 'ACKNOWLEDGED', 'DISPUTED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "TaskKind" AS ENUM ('TURNOVER_CLEAN', 'STAYOVER_SERVICE', 'INSPECTION', 'OPENING_CHECKLIST', 'CLOSING_CHECKLIST', 'PREVENTIVE_MAINTENANCE', 'AMC_SERVICE', 'REPAIR', 'PURCHASE', 'STOCK_COUNT', 'GUEST_REQUEST', 'ADMIN', 'OTHER');

-- CreateEnum
CREATE TYPE "TaskState" AS ENUM ('SCHEDULED', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'BLOCKED', 'SUBMITTED', 'APPROVED', 'REOPENED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "Priority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "WorkOrderState" AS ENUM ('REPORTED', 'TRIAGED', 'ESTIMATED', 'APPROVED', 'SCHEDULED', 'PARTS_ORDERED', 'IN_PROGRESS', 'INSPECTION', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MealPopulation" AS ENUM ('GUEST', 'STAFF', 'VENDOR');

-- CreateEnum
CREATE TYPE "MealServiceStatus" AS ENUM ('PLANNED', 'LOCKED', 'SERVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "KitchenOrderStatus" AS ENUM ('REQUESTED', 'ACCEPTED', 'PREPARING', 'SERVED', 'POSTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('PURCHASE_RECEIPT', 'FARM_HARVEST', 'ISSUE', 'RECIPE_CONSUMPTION', 'TRANSFER_OUT', 'TRANSFER_IN', 'RETURN_TO_VENDOR', 'WASTE', 'COUNT_ADJUSTMENT');

-- CreateEnum
CREATE TYPE "ValuationMethod" AS ENUM ('FIFO', 'WEIGHTED_AVERAGE');

-- CreateEnum
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('DRAFT', 'REQUESTED', 'APPROVED', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AttendanceEventType" AS ENUM ('SIGN_IN', 'SIGN_OUT');

-- CreateEnum
CREATE TYPE "VerificationState" AS ENUM ('UNVERIFIED', 'VERIFIED', 'FLAGGED', 'REJECTED');

-- CreateEnum
CREATE TYPE "StaffRequestKind" AS ENUM ('LEAVE', 'MISSED_PUNCH', 'OVERTIME', 'CORRECTION');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PayBasis" AS ENUM ('MONTHLY', 'DAILY', 'HOURLY');

-- CreateEnum
CREATE TYPE "PayrollStatus" AS ENUM ('PREVIEW', 'IN_REVIEW', 'APPROVED', 'LOCKED', 'PAID', 'REOPENED');

-- CreateEnum
CREATE TYPE "ConsentPurpose" AS ENUM ('TRANSACTIONAL_WHATSAPP', 'MARKETING_WHATSAPP', 'MARKETING_EMAIL', 'REVIEW_PUBLICATION', 'DATA_PROCESSING');

-- CreateEnum
CREATE TYPE "ConsentState" AS ENUM ('GRANTED', 'DENIED', 'WITHDRAWN', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "Channel" AS ENUM ('WEBSITE', 'WHATSAPP', 'PHONE', 'EMAIL', 'INSTAGRAM', 'WALK_IN', 'OTA', 'REFERRAL', 'IMPORT');

-- CreateEnum
CREATE TYPE "MessageState" AS ENUM ('DRAFTED', 'QUEUED', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "MessageDirection" AS ENUM ('INBOUND', 'OUTBOUND');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('WHATSAPP', 'EMAIL', 'SMS', 'IN_APP');

-- CreateEnum
CREATE TYPE "ReviewState" AS ENUM ('NEW', 'TRIAGED', 'ACTION_ASSIGNED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "PublishState" AS ENUM ('NOT_ELIGIBLE', 'AWAITING_APPROVAL', 'PUBLISHED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ImportKind" AS ENUM ('CONTACTS', 'ENQUIRIES', 'BOOKINGS', 'OPENING_BALANCES', 'STOCK_ITEMS', 'ASSETS');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('STAGED', 'MAPPED', 'VALIDATED', 'PREVIEWED', 'APPROVED', 'IMPORTING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "ImportRowStatus" AS ENUM ('VALID', 'INVALID', 'DUPLICATE_CANDIDATE', 'IMPORTED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "DataRequestKind" AS ENUM ('EXPORT', 'DELETE');

-- CreateEnum
CREATE TYPE "IdType" AS ENUM ('AADHAAR', 'PASSPORT', 'DRIVING_LICENCE', 'VOTER_ID', 'OTHER');

-- CreateEnum
CREATE TYPE "MediaKind" AS ENUM ('IMAGE', 'VIDEO', 'DOCUMENT');

-- CreateEnum
CREATE TYPE "PageStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "ServiceRequestKind" AS ENUM ('GUEST_REQUEST', 'LOST_FOUND', 'DAMAGE_REPORT', 'COMPLAINT');

-- CreateTable
CREATE TABLE "Organization" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "status" "OrgStatus" NOT NULL DEFAULT 'TRIAL',
    "baseCurrency" TEXT NOT NULL DEFAULT 'INR',
    "planCode" TEXT,
    "propertyQuota" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" CITEXT NOT NULL,
    "phone" TEXT,
    "name" TEXT NOT NULL,
    "isPlatformOperator" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "organizationId" UUID,
    "payload" JSONB NOT NULL,
    "signatureOk" BOOLEAN NOT NULL,
    "processedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalEntity" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "entityType" "EntityType" NOT NULL,
    "gstin" TEXT,
    "gstStatus" TEXT NOT NULL,
    "stateCode" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "panLast4" TEXT,
    "invoicePrefix" TEXT NOT NULL DEFAULT 'INV',
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalEntity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Property" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "legalEntityId" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "addressLine1" TEXT NOT NULL,
    "addressLine2" TEXT,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "pincode" TEXT NOT NULL,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "geofenceMeters" INTEGER NOT NULL DEFAULT 150,
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "checkInTime" TEXT NOT NULL DEFAULT '12:30',
    "checkOutTime" TEXT NOT NULL DEFAULT '10:30',
    "turnoverBufferMinutes" INTEGER NOT NULL DEFAULT 120,
    "manualHoldMaxHours" INTEGER NOT NULL DEFAULT 24,
    "checkoutHoldMinutes" INTEGER NOT NULL DEFAULT 15,
    "pricesIncludeTax" BOOLEAN NOT NULL DEFAULT false,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Property_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropertyEntityPeriod" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "legalEntityId" UUID NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropertyEntityPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Role" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "baseRole" "BaseRole" NOT NULL,
    "permissions" TEXT[],
    "maxDiscountBp" INTEGER NOT NULL DEFAULT 0,
    "maxEventDiscountBp" INTEGER NOT NULL DEFAULT 0,
    "maxExpenseApprovalPaise" INTEGER NOT NULL DEFAULT 0,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Membership" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "displayName" TEXT NOT NULL,
    "phone" TEXT,
    "preferredLanguage" TEXT NOT NULL DEFAULT 'en',
    "pinHash" TEXT,
    "pinFailedCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "permissionOverrides" JSONB,
    "status" "MembershipStatus" NOT NULL DEFAULT 'INVITED',
    "invitedAt" TIMESTAMP(3),
    "invitedByMembershipId" UUID,
    "acceptedAt" TIMESTAMP(3),
    "activeFrom" DATE NOT NULL,
    "activeTo" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MembershipProperty" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MembershipProperty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID,
    "actorMembershipId" UUID,
    "actorUserId" UUID,
    "actorKind" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "requestId" TEXT,
    "effectiveAt" TIMESTAMP(3),
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportAccessGrant" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "operatorUserId" UUID NOT NULL,
    "approvedByMembershipId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "scope" TEXT[],
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupportAccessGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DecisionRecord" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "questionRefs" TEXT[],
    "question" TEXT NOT NULL,
    "currentText" TEXT NOT NULL,
    "options" JSONB,
    "impact" TEXT,
    "ownerName" TEXT,
    "status" "DecisionStatus" NOT NULL DEFAULT 'OPEN',
    "approvedValue" JSONB,
    "evidence" TEXT,
    "effectiveDate" DATE,
    "gatedFeatures" TEXT[],
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DecisionRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NumberSequence" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "legalEntityId" UUID,
    "key" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "nextValue" INTEGER NOT NULL DEFAULT 1,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NumberSequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyKey" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "membershipId" UUID,
    "responseStatus" INTEGER,
    "responseBody" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IdempotencyKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Page" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "blocks" JSONB NOT NULL,
    "seoTitle" TEXT,
    "seoDesc" TEXT,
    "status" "PageStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Page_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "kind" "MediaKind" NOT NULL,
    "storageKey" TEXT NOT NULL,
    "isPrivate" BOOLEAN NOT NULL DEFAULT false,
    "mimeType" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "capturedAt" TIMESTAMP(3),
    "alt" TEXT,
    "productId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "deleteDueAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "uploadedByMembershipId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Amenity" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "icon" TEXT,
    "category" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Amenity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductAmenity" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "amenityId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductAmenity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Faq" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Faq_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Policy" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "kind" "PolicyKind" NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "PolicyStatus" NOT NULL DEFAULT 'DRAFT',
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "rules" JSONB,
    "decisionCode" TEXT,
    "approvedByMembershipId" UUID,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Unit" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "bedrooms" INTEGER NOT NULL,
    "bedConfig" TEXT,
    "baseOccupancy" INTEGER NOT NULL,
    "maxAdults" INTEGER NOT NULL,
    "maxChildren" INTEGER NOT NULL,
    "maxOccupancy" INTEGER NOT NULL,
    "accessibility" TEXT,
    "petsAllowed" BOOLEAN NOT NULL DEFAULT true,
    "readiness" "Readiness" NOT NULL DEFAULT 'READY',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Unit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "ProductKind" NOT NULL,
    "description" TEXT,
    "isWholeProperty" BOOLEAN NOT NULL DEFAULT false,
    "baseOccupancy" INTEGER NOT NULL,
    "maxOccupancy" INTEGER NOT NULL,
    "sellOnline" BOOLEAN NOT NULL DEFAULT true,
    "instantBook" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductUnit" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResourceClaim" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "kind" "ClaimKind" NOT NULL,
    "startAt" TIMESTAMPTZ(6) NOT NULL,
    "endAt" TIMESTAMPTZ(6) NOT NULL,
    "blockedUntil" TIMESTAMPTZ(6) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "holdExpiresAt" TIMESTAMPTZ(6),
    "bookingProductId" UUID,
    "blockId" UUID,
    "channelReservationId" UUID,
    "releasedAt" TIMESTAMP(3),
    "releaseReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResourceClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryBlock" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "kind" "ClaimKind" NOT NULL,
    "startAt" TIMESTAMPTZ(6) NOT NULL,
    "endAt" TIMESTAMPTZ(6) NOT NULL,
    "reason" TEXT NOT NULL,
    "workOrderId" UUID,
    "createdByMembershipId" UUID NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChannelConnector" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "channel" "ChannelKind" NOT NULL,
    "capability" "ConnectorCapability" NOT NULL,
    "productId" UUID NOT NULL,
    "listingRef" TEXT,
    "importUrl" TEXT,
    "exportToken" TEXT NOT NULL,
    "credentialsRef" TEXT,
    "freshnessTargetMinutes" INTEGER NOT NULL DEFAULT 60,
    "lastFetchAt" TIMESTAMP(3),
    "lastSuccessAt" TIMESTAMP(3),
    "lastError" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChannelConnector_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChannelReservation" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "connectorId" UUID NOT NULL,
    "externalId" TEXT NOT NULL,
    "startAt" TIMESTAMPTZ(6) NOT NULL,
    "endAt" TIMESTAMPTZ(6) NOT NULL,
    "guestName" TEXT,
    "grossPaise" INTEGER,
    "status" "ChannelReservationStatus" NOT NULL DEFAULT 'RECEIVED',
    "bookingId" UUID,
    "approvedByMembershipId" UUID,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "raw" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChannelReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MealPlanDef" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "meals" "MealType"[],
    "adultPricePaise" INTEGER NOT NULL,
    "childPricePaise" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MealPlanDef_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgeBand" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "minAge" INTEGER NOT NULL,
    "maxAge" INTEGER,
    "ratePercentBp" INTEGER NOT NULL,
    "countsTowardOccupancy" BOOLEAN NOT NULL DEFAULT true,
    "policyVersion" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgeBand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RatePlan" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "productId" UUID NOT NULL,
    "mealPlanId" UUID,
    "isRefundable" BOOLEAN NOT NULL DEFAULT true,
    "cancellationPolicyId" UUID,
    "discountBp" INTEGER NOT NULL DEFAULT 0,
    "minNights" INTEGER NOT NULL DEFAULT 1,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "validFrom" DATE,
    "validTo" DATE,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RatePlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Season" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "minNights" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Season_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeasonRate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "seasonId" UUID,
    "ratePlanId" UUID NOT NULL,
    "weekdayRatePaise" INTEGER NOT NULL,
    "weekendRatePaise" INTEGER NOT NULL,
    "extraAdultPaise" INTEGER NOT NULL DEFAULT 0,
    "hourlyRatePaise" INTEGER,
    "sourceDocument" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeasonRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyRate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "ratePlanId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "ratePaise" INTEGER,
    "minNights" INTEGER,
    "closedToArrival" BOOLEAN NOT NULL DEFAULT false,
    "closedToDeparture" BOOLEAN NOT NULL DEFAULT false,
    "stopSell" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PricingRule" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "ratePlanId" UUID,
    "kind" "PricingRuleKind" NOT NULL,
    "name" TEXT NOT NULL,
    "adjustBp" INTEGER NOT NULL,
    "minAllowedBp" INTEGER NOT NULL,
    "maxAllowedBp" INTEGER NOT NULL,
    "dateFrom" DATE,
    "dateTo" DATE,
    "params" JSONB,
    "floorPaise" INTEGER,
    "ceilingPaise" INTEGER,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PricingRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxProfile" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "legalEntityId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" "TaxProfileStatus" NOT NULL DEFAULT 'DRAFT',
    "pricesIncludeTax" BOOLEAN NOT NULL DEFAULT false,
    "taxPointRule" "TaxPointRule" NOT NULL DEFAULT 'UNDECIDED',
    "itcEnabled" BOOLEAN NOT NULL DEFAULT false,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "reviewedBy" TEXT,
    "approvedByMembershipId" UUID,
    "approvedAt" TIMESTAMP(3),
    "testExamples" JSONB,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxRule" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "taxProfileId" UUID NOT NULL,
    "category" "TaxCategory" NOT NULL,
    "minUnitDayPaise" INTEGER,
    "maxUnitDayPaise" INTEGER,
    "rateBp" INTEGER NOT NULL,
    "sacCode" TEXT,
    "itcEligible" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AddOn" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "pricePaise" INTEGER NOT NULL,
    "unit" "AddOnUnit" NOT NULL,
    "taxCategory" "TaxCategory" NOT NULL,
    "needsKitchen" BOOLEAN NOT NULL DEFAULT false,
    "sellOnline" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AddOn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Coupon" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "code" CITEXT NOT NULL,
    "type" "DiscountType" NOT NULL,
    "value" INTEGER NOT NULL,
    "maxDiscountPaise" INTEGER,
    "validFrom" TIMESTAMP(3),
    "validTo" TIMESTAMP(3),
    "stayFrom" DATE,
    "stayTo" DATE,
    "appliesToKind" "ProductKind",
    "maxUses" INTEGER,
    "usesCount" INTEGER NOT NULL DEFAULT 0,
    "stackable" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdByMembershipId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Coupon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CouponRedemption" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "couponId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "discountPaise" INTEGER NOT NULL,
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CouponRedemption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Quote" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "enquiryId" UUID,
    "contactId" UUID,
    "quoteGroupId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "QuoteStatus" NOT NULL DEFAULT 'DRAFT',
    "kind" "ProductKind" NOT NULL,
    "startAt" TIMESTAMPTZ(6) NOT NULL,
    "endAt" TIMESTAMPTZ(6) NOT NULL,
    "adults" INTEGER NOT NULL,
    "childAges" INTEGER[],
    "attendees" INTEGER,
    "eventDetails" JSONB,
    "inputs" JSONB NOT NULL,
    "ruleVersion" TEXT NOT NULL,
    "taxProfileId" UUID,
    "policySnapshot" JSONB NOT NULL,
    "subtotalPaise" INTEGER NOT NULL,
    "discountPaise" INTEGER NOT NULL,
    "taxPaise" INTEGER NOT NULL,
    "totalPaise" INTEGER NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "createdByMembershipId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Quote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuoteLine" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "quoteId" UUID NOT NULL,
    "kind" "QuoteLineKind" NOT NULL,
    "productId" UUID,
    "ratePlanId" UUID,
    "addOnId" UUID,
    "serviceDate" DATE,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL,
    "unitPricePaise" INTEGER NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "taxCategory" "TaxCategory",
    "taxRateBp" INTEGER NOT NULL DEFAULT 0,
    "taxPaise" INTEGER NOT NULL DEFAULT 0,
    "explanation" JSONB,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuoteLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contact" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT,
    "phoneE164" TEXT,
    "email" CITEXT,
    "language" TEXT NOT NULL DEFAULT 'en',
    "city" TEXT,
    "country" TEXT NOT NULL DEFAULT 'IN',
    "isForeignNational" BOOLEAN NOT NULL DEFAULT false,
    "birthday" DATE,
    "anniversary" DATE,
    "companyName" TEXT,
    "gstin" TEXT,
    "tags" TEXT[],
    "source" "Channel",
    "importBatchId" UUID,
    "originalRef" TEXT,
    "authUserId" UUID,
    "mergedIntoId" UUID,
    "isBlocked" BOOLEAN NOT NULL DEFAULT false,
    "blockedReason" TEXT,
    "deletedAt" TIMESTAMP(3),
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactConsent" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "contactId" UUID NOT NULL,
    "purpose" "ConsentPurpose" NOT NULL,
    "state" "ConsentState" NOT NULL,
    "source" TEXT NOT NULL,
    "noticeVersion" TEXT,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContactConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactNote" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "contactId" UUID NOT NULL,
    "bookingId" UUID,
    "body" TEXT NOT NULL,
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "authorMembershipId" UUID NOT NULL,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContactNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Enquiry" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID,
    "contactId" UUID,
    "channel" "Channel" NOT NULL,
    "name" TEXT NOT NULL,
    "phoneE164" TEXT,
    "email" CITEXT,
    "productInterest" TEXT,
    "adults" INTEGER,
    "childAges" INTEGER[],
    "budgetPaise" INTEGER,
    "message" TEXT,
    "status" "EnquiryStatus" NOT NULL DEFAULT 'NEW',
    "lostReason" TEXT,
    "assigneeMembershipId" UUID,
    "nextFollowUpAt" TIMESTAMP(3),
    "importBatchId" UUID,
    "originalRef" TEXT,
    "utm" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Enquiry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EnquiryDate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "enquiryId" UUID NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT true,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EnquiryDate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Message" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID,
    "contactId" UUID,
    "enquiryId" UUID,
    "bookingId" UUID,
    "channel" "NotificationChannel" NOT NULL,
    "direction" "MessageDirection" NOT NULL,
    "templateKey" TEXT,
    "templateVersion" INTEGER,
    "body" TEXT NOT NULL,
    "attachments" JSONB,
    "state" "MessageState" NOT NULL DEFAULT 'DRAFTED',
    "provider" TEXT,
    "providerMessageId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "sentByMembershipId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "kind" "ImportKind" NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSha256" TEXT NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'STAGED',
    "mapping" JSONB,
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "validRows" INTEGER NOT NULL DEFAULT 0,
    "importedRows" INTEGER NOT NULL DEFAULT 0,
    "duplicateRows" INTEGER NOT NULL DEFAULT 0,
    "failedRows" INTEGER NOT NULL DEFAULT 0,
    "approvedByMembershipId" UUID,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportRow" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "raw" JSONB NOT NULL,
    "normalised" JSONB,
    "status" "ImportRowStatus" NOT NULL,
    "errors" TEXT[],
    "duplicateOfId" UUID,
    "createdEntityId" UUID,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportRow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataRequest" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "contactId" UUID NOT NULL,
    "kind" "DataRequestKind" NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "verifiedAt" TIMESTAMP(3),
    "reviewedByMembershipId" UUID,
    "completedAt" TIMESTAMP(3),
    "retentionExceptions" TEXT[],
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "contactId" UUID NOT NULL,
    "enquiryId" UUID,
    "quoteId" UUID,
    "kind" "ProductKind" NOT NULL,
    "status" "BookingStatus" NOT NULL,
    "paymentState" "PaymentState" NOT NULL DEFAULT 'UNPAID',
    "source" "BookingSource" NOT NULL,
    "channel" "ChannelKind" NOT NULL DEFAULT 'DIRECT',
    "channelRef" TEXT,
    "startAt" TIMESTAMPTZ(6) NOT NULL,
    "endAt" TIMESTAMPTZ(6) NOT NULL,
    "checkInDate" DATE NOT NULL,
    "checkOutDate" DATE NOT NULL,
    "adults" INTEGER NOT NULL,
    "childAges" INTEGER[],
    "holdExpiresAt" TIMESTAMP(3),
    "holdReason" TEXT,
    "policySnapshot" JSONB NOT NULL,
    "taxProfileId" UUID,
    "arrivalEta" TEXT,
    "specialRequests" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "checkedInAt" TIMESTAMP(3),
    "checkedOutAt" TIMESTAMP(3),
    "actualDepartureAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "noShowAt" TIMESTAMP(3),
    "createdByMembershipId" UUID,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingProduct" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "ratePlanId" UUID NOT NULL,
    "adults" INTEGER NOT NULL,
    "childAges" INTEGER[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingGuest" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "fullName" TEXT NOT NULL,
    "age" INTEGER,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "isForeignNational" BOOLEAN NOT NULL DEFAULT false,
    "nationality" TEXT,
    "diet" "DietType",
    "allergyNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingGuest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuestIdDocument" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "bookingGuestId" UUID NOT NULL,
    "idType" "IdType" NOT NULL,
    "idLast4" TEXT,
    "mediaId" UUID,
    "policyVersion" INTEGER NOT NULL,
    "capturedByMembershipId" UUID NOT NULL,
    "verifiedByMembershipId" UUID,
    "deleteDueAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletionProof" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuestIdDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ForeignGuestReport" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "bookingGuestId" UUID NOT NULL,
    "arrivalDueAt" TIMESTAMP(3) NOT NULL,
    "arrivalFiledAt" TIMESTAMP(3),
    "arrivalRef" TEXT,
    "departureDueAt" TIMESTAMP(3),
    "departureFiledAt" TIMESTAMP(3),
    "departureRef" TEXT,
    "filedByMembershipId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ForeignGuestReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingStatusHistory" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "fromStatus" "BookingStatus",
    "toStatus" "BookingStatus" NOT NULL,
    "trigger" TEXT NOT NULL,
    "reason" TEXT,
    "actorMembershipId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Folio" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "kind" "FolioKind" NOT NULL,
    "isClosed" BOOLEAN NOT NULL DEFAULT false,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Folio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FolioLine" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "folioId" UUID NOT NULL,
    "kind" "FolioLineKind" NOT NULL,
    "serviceDate" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL,
    "unitPricePaise" INTEGER NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "taxCategory" "TaxCategory",
    "taxRateBp" INTEGER NOT NULL DEFAULT 0,
    "taxPaise" INTEGER NOT NULL DEFAULT 0,
    "sourceType" TEXT,
    "sourceId" UUID,
    "approvedByMembershipId" UUID,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "replacesLineId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FolioLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceRequest" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "kind" "ServiceRequestKind" NOT NULL,
    "description" TEXT NOT NULL,
    "unitId" UUID,
    "taskId" UUID,
    "resolution" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdByMembershipId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentProviderAccount" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "legalEntityId" UUID NOT NULL,
    "provider" "PaymentProvider" NOT NULL,
    "merchantId" TEXT NOT NULL,
    "credentialsRef" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "ledgerAccountId" UUID NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentProviderAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentIntent" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "providerAccountId" UUID NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "purpose" "ReceiptPurpose" NOT NULL,
    "providerOrderId" TEXT NOT NULL,
    "status" "IntentStatus" NOT NULL DEFAULT 'CREATED',
    "expiresAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentIntent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Receipt" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "legalEntityId" UUID NOT NULL,
    "contactId" UUID,
    "method" "ReceiptMethod" NOT NULL,
    "purpose" "ReceiptPurpose" NOT NULL,
    "status" "ReceiptStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "amountPaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "intentId" UUID,
    "providerTxnId" TEXT,
    "payerReference" TEXT,
    "depositAccountId" UUID NOT NULL,
    "attachmentId" UUID,
    "receiptNumber" TEXT,
    "enteredByMembershipId" UUID,
    "verifiedByMembershipId" UUID,
    "verifiedAt" TIMESTAMP(3),
    "possibleDuplicateOfId" UUID,
    "journalEntryId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptAllocation" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "folioId" UUID,
    "amountPaise" INTEGER NOT NULL,
    "taxableAmountPaise" INTEGER NOT NULL,
    "taxPaise" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReceiptAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Refund" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'REQUESTED',
    "amountPaise" INTEGER NOT NULL,
    "calculation" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "approvedByMembershipId" UUID,
    "providerRefundId" TEXT,
    "submissionKey" TEXT NOT NULL,
    "paidFromAccountId" UUID NOT NULL,
    "succeededAt" TIMESTAMP(3),
    "journalEntryId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Settlement" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "kind" "SettlementKind" NOT NULL,
    "providerAccountId" UUID,
    "channel" "ChannelKind",
    "externalRef" TEXT NOT NULL,
    "bankAccountId" UUID NOT NULL,
    "grossPaise" INTEGER NOT NULL,
    "refundsPaise" INTEGER NOT NULL DEFAULT 0,
    "feesPaise" INTEGER NOT NULL DEFAULT 0,
    "feeTaxPaise" INTEGER NOT NULL DEFAULT 0,
    "withholdingPaise" INTEGER NOT NULL DEFAULT 0,
    "expectedNetPaise" INTEGER NOT NULL,
    "bankCreditPaise" INTEGER,
    "settledAt" TIMESTAMP(3),
    "status" "SettlementStatus" NOT NULL DEFAULT 'EXPECTED',
    "journalEntryId" UUID,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Settlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SettlementLine" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "settlementId" UUID NOT NULL,
    "receiptId" UUID,
    "refundId" UUID,
    "bookingCode" TEXT,
    "amountPaise" INTEGER NOT NULL,
    "feePaise" INTEGER NOT NULL DEFAULT 0,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SettlementLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "legalEntityId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "kind" "InvoiceKind" NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "series" TEXT NOT NULL,
    "number" TEXT,
    "fiscalYear" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3),
    "sellerSnapshot" JSONB NOT NULL,
    "buyerName" TEXT NOT NULL,
    "buyerGstin" TEXT,
    "buyerAddress" TEXT,
    "placeOfSupply" TEXT NOT NULL,
    "taxProfileId" UUID,
    "subtotalPaise" INTEGER NOT NULL,
    "cgstPaise" INTEGER NOT NULL DEFAULT 0,
    "sgstPaise" INTEGER NOT NULL DEFAULT 0,
    "igstPaise" INTEGER NOT NULL DEFAULT 0,
    "totalPaise" INTEGER NOT NULL,
    "advancesAppliedPaise" INTEGER NOT NULL DEFAULT 0,
    "originalInvoiceId" UUID,
    "voidReason" TEXT,
    "pdfStorageKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceLine" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "folioLineId" UUID,
    "description" TEXT NOT NULL,
    "sacCode" TEXT,
    "quantity" DECIMAL(10,2) NOT NULL,
    "unitPricePaise" INTEGER NOT NULL,
    "taxableValuePaise" INTEGER NOT NULL,
    "taxRateBp" INTEGER NOT NULL,
    "taxPaise" INTEGER NOT NULL,
    "totalPaise" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceReceiptLink" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvoiceReceiptLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationTemplate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "version" INTEGER NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "providerTemplateName" TEXT,
    "providerApproval" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AutomationRule" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID,
    "event" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "delayMinutes" INTEGER NOT NULL DEFAULT 0,
    "conditions" JSONB,
    "consentBasis" "ConsentPurpose",
    "suppressWhen" TEXT[],
    "quietHours" TEXT,
    "isPaused" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AutomationRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID,
    "event" TEXT NOT NULL,
    "ruleId" UUID,
    "channel" "NotificationChannel" NOT NULL,
    "recipient" TEXT NOT NULL,
    "contactId" UUID,
    "bookingId" UUID,
    "membershipId" UUID,
    "payload" JSONB NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "state" "MessageState" NOT NULL DEFAULT 'QUEUED',
    "scheduledFor" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3),
    "messageId" UUID,
    "suppressedReason" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DigestRun" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "digestDate" DATE NOT NULL,
    "cutoffAt" TIMESTAMP(3) NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "summary" JSONB,
    "missingData" JSONB,
    "sentTo" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DigestRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskTemplate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "TaskKind" NOT NULL,
    "unitId" UUID,
    "assetId" UUID,
    "recurrence" TEXT,
    "trigger" TEXT,
    "plannedMinutes" INTEGER,
    "roleId" UUID,
    "verifierRoleId" UUID,
    "priority" "Priority" NOT NULL DEFAULT 'NORMAL',
    "dueTime" TEXT,
    "escalateAfterMinutes" INTEGER,
    "evidenceRequired" BOOLEAN NOT NULL DEFAULT true,
    "minPhotos" INTEGER NOT NULL DEFAULT 1,
    "dependsOnTemplateId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaskTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChecklistVersion" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "items" JSONB NOT NULL,
    "approvedByMembershipId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChecklistVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Task" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "templateId" UUID,
    "checklistVersionId" UUID,
    "kind" "TaskKind" NOT NULL,
    "title" TEXT NOT NULL,
    "state" "TaskState" NOT NULL DEFAULT 'SCHEDULED',
    "priority" "Priority" NOT NULL DEFAULT 'NORMAL',
    "unitId" UUID,
    "bookingId" UUID,
    "assetId" UUID,
    "workOrderId" UUID,
    "assigneeMembershipId" UUID,
    "verifierMembershipId" UUID,
    "originalDueAt" TIMESTAMP(3) NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "startedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "qaResult" TEXT,
    "checklistResult" JSONB,
    "reopenCount" INTEGER NOT NULL DEFAULT 0,
    "guestPresent" BOOLEAN,
    "doNotDisturb" BOOLEAN NOT NULL DEFAULT false,
    "occurrenceKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskEvidence" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "mediaId" UUID NOT NULL,
    "capturedAt" TIMESTAMP(3),
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "accuracyM" INTEGER,
    "isUnverified" BOOLEAN NOT NULL DEFAULT false,
    "duplicateOfMediaId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaskEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Asset" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "location" TEXT,
    "unitId" UUID,
    "make" TEXT,
    "model" TEXT,
    "serial" TEXT,
    "installDate" DATE,
    "vendorId" UUID,
    "purchaseCostPaise" INTEGER,
    "purchaseRef" TEXT,
    "warrantyUntil" DATE,
    "usefulLifeMonths" INTEGER,
    "isCapitalised" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AmcContract" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "assetId" UUID,
    "vendorId" UUID NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "visitsPerYear" INTEGER,
    "costPaise" INTEGER,
    "terms" TEXT,
    "documentId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AmcContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeterReading" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "value" DECIMAL(14,2) NOT NULL,
    "unitLabel" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL,
    "recordedByMembershipId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MeterReading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkOrder" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "state" "WorkOrderState" NOT NULL DEFAULT 'REPORTED',
    "priority" "Priority" NOT NULL,
    "isSafetyCritical" BOOLEAN NOT NULL DEFAULT false,
    "isPreventive" BOOLEAN NOT NULL DEFAULT false,
    "assetId" UUID,
    "unitId" UUID,
    "vendorId" UUID,
    "estimatePaise" INTEGER,
    "approvedLimitPaise" INTEGER,
    "approvedByMembershipId" UUID,
    "ownerMembershipId" UUID,
    "blocksUnit" BOOLEAN NOT NULL DEFAULT false,
    "downtimeStart" TIMESTAMP(3),
    "downtimeEnd" TIMESTAMP(3),
    "affectedBookingIds" TEXT[],
    "isRepeatFault" BOOLEAN NOT NULL DEFAULT false,
    "warrantyClaim" BOOLEAN NOT NULL DEFAULT false,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockItem" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "baseUnit" TEXT NOT NULL,
    "valuation" "ValuationMethod" NOT NULL DEFAULT 'WEIGHTED_AVERAGE',
    "shelfLifeDays" INTEGER,
    "isPerishable" BOOLEAN NOT NULL DEFAULT false,
    "defaultVendorId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UnitConversion" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "stockItemId" UUID NOT NULL,
    "unitLabel" TEXT NOT NULL,
    "toBaseFactor" DECIMAL(14,6) NOT NULL,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UnitConversion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockLocation" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockLevelRule" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "stockItemId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "minQty" DECIMAL(14,3) NOT NULL,
    "reorderQty" DECIMAL(14,3) NOT NULL,
    "maxQty" DECIMAL(14,3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockLevelRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockBatch" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "stockItemId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "qtyReceived" DECIMAL(14,3) NOT NULL,
    "unitCostPaiseMilli" INTEGER NOT NULL,
    "valuationSource" TEXT NOT NULL,
    "goodsReceiptLineId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "stockItemId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "batchId" UUID,
    "type" "StockMovementType" NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "unitLabel" TEXT NOT NULL,
    "baseQty" DECIMAL(14,3) NOT NULL,
    "costPaise" INTEGER NOT NULL,
    "costSource" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "mealServiceId" UUID,
    "kitchenOrderId" UUID,
    "goodsReceiptLineId" UUID,
    "workOrderId" UUID,
    "stockCountLineId" UUID,
    "reason" TEXT,
    "actorMembershipId" UUID NOT NULL,
    "requestKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockCount" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "countedAt" TIMESTAMP(3) NOT NULL,
    "countedByMembershipId" UUID NOT NULL,
    "approvedByMembershipId" UUID,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockCount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockCountLine" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "countId" UUID NOT NULL,
    "stockItemId" UUID NOT NULL,
    "expectedQty" DECIMAL(14,3) NOT NULL,
    "countedQty" DECIMAL(14,3) NOT NULL,
    "varianceReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockCountLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrder" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "vendorId" UUID,
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "requestedByMembershipId" UUID NOT NULL,
    "approvedByMembershipId" UUID,
    "expectedAt" TIMESTAMP(3),
    "isPettyPurchase" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrderLine" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "purchaseOrderId" UUID NOT NULL,
    "stockItemId" UUID NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "unitLabel" TEXT NOT NULL,
    "expectedUnitPricePaise" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseOrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GoodsReceipt" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "purchaseOrderId" UUID,
    "vendorId" UUID,
    "locationId" UUID NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "receivedByMembershipId" UUID NOT NULL,
    "qualityNotes" TEXT,
    "expenseId" UUID,
    "isFarmHarvest" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GoodsReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GoodsReceiptLine" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "goodsReceiptId" UUID NOT NULL,
    "stockItemId" UUID NOT NULL,
    "qtyOrdered" DECIMAL(14,3),
    "qtyReceived" DECIMAL(14,3) NOT NULL,
    "qtyRejected" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "unitLabel" TEXT NOT NULL,
    "unitPricePaise" INTEGER,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GoodsReceiptLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuItem" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT,
    "diet" "DietType" NOT NULL,
    "allergens" TEXT[],
    "pricePaise" INTEGER NOT NULL,
    "taxCategory" "TaxCategory" NOT NULL DEFAULT 'FOOD',
    "isFixedMenu" BOOLEAN NOT NULL DEFAULT false,
    "isAlaCarte" BOOLEAN NOT NULL DEFAULT true,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MenuItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Recipe" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "menuItemId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "yieldServings" DECIMAL(10,2) NOT NULL,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Recipe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecipeLine" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "recipeId" UUID NOT NULL,
    "stockItemId" UUID NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "unitLabel" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecipeLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FixedMenu" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "mealType" "MealType" NOT NULL,
    "menuItemIds" TEXT[],
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FixedMenu_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MealService" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "mealType" "MealType" NOT NULL,
    "population" "MealPopulation" NOT NULL,
    "bookingId" UUID,
    "plannedAdults" INTEGER NOT NULL DEFAULT 0,
    "plannedChildren" INTEGER NOT NULL DEFAULT 0,
    "dietCounts" JSONB NOT NULL,
    "allergyNotes" TEXT,
    "actualServings" INTEGER,
    "status" "MealServiceStatus" NOT NULL DEFAULT 'PLANNED',
    "lockedAt" TIMESTAMP(3),
    "servedAt" TIMESTAMP(3),
    "changeRequestNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MealService_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KitchenOrder" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "unitId" UUID,
    "status" "KitchenOrderStatus" NOT NULL DEFAULT 'REQUESTED',
    "approvedByGuest" BOOLEAN NOT NULL DEFAULT false,
    "placedByMembershipId" UUID,
    "notes" TEXT,
    "totalPaise" INTEGER NOT NULL,
    "servedAt" TIMESTAMP(3),
    "folioLineId" UUID,
    "requestKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KitchenOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KitchenOrderItem" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "menuItemId" UUID NOT NULL,
    "recipeId" UUID,
    "quantity" INTEGER NOT NULL,
    "unitPricePaise" INTEGER NOT NULL,
    "wastedQty" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KitchenOrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vendor" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "gstin" TEXT,
    "upiId" TEXT,
    "category" TEXT,
    "isOwnFarm" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vendor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerAccount" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "legalEntityId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "AccountType" NOT NULL,
    "subtype" "AccountSubtype" NOT NULL,
    "costBehaviour" "CostBehaviour" NOT NULL DEFAULT 'NOT_APPLICABLE',
    "isCapital" BOOLEAN NOT NULL DEFAULT false,
    "sheetCategory" TEXT,
    "parentId" UUID,
    "custodianMembershipId" UUID,
    "propertyId" UUID,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LedgerAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalEntry" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "legalEntityId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "memo" TEXT NOT NULL,
    "sourceType" "JournalSource" NOT NULL,
    "sourceId" UUID,
    "reversesId" UUID,
    "actorMembershipId" UUID,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalLine" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "journalEntryId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "debitPaise" INTEGER NOT NULL DEFAULT 0,
    "creditPaise" INTEGER NOT NULL DEFAULT 0,
    "propertyId" UUID,
    "bookingId" UUID,
    "contactId" UUID,
    "vendorId" UUID,
    "membershipId" UUID,
    "category" TEXT,
    "memo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JournalLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FiscalPeriod" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "legalEntityId" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "status" "PeriodStatus" NOT NULL DEFAULT 'OPEN',
    "checklist" JSONB,
    "lockedAt" TIMESTAMP(3),
    "lockedByMembershipId" UUID,
    "reopenReason" TEXT,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FiscalPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AllocationRule" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "method" "AllocationMethod" NOT NULL,
    "version" INTEGER NOT NULL,
    "weights" JSONB,
    "effectiveFrom" DATE NOT NULL,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AllocationRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "legalEntityId" UUID NOT NULL,
    "propertyId" UUID,
    "vendorId" UUID,
    "categoryAccountId" UUID NOT NULL,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'DRAFT',
    "description" TEXT NOT NULL,
    "billRef" TEXT,
    "amountPaise" INTEGER NOT NULL,
    "taxPaise" INTEGER NOT NULL DEFAULT 0,
    "totalPaise" INTEGER NOT NULL,
    "incurredAt" TIMESTAMP(3) NOT NULL,
    "dueDate" DATE,
    "fundingSource" "FundingSource" NOT NULL,
    "fundingAccountId" UUID,
    "spentByMembershipId" UUID NOT NULL,
    "approvedByMembershipId" UUID,
    "approvedAt" TIMESTAMP(3),
    "receiptMediaIds" TEXT[],
    "missingReceiptReason" TEXT,
    "taskId" UUID,
    "workOrderId" UUID,
    "occurrenceId" UUID,
    "allocationRuleId" UUID,
    "requestKey" TEXT,
    "journalEntryId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseAllocation" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "expenseId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "ruleVersion" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExpenseAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringExpenseTemplate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "propertyId" UUID,
    "vendorId" UUID,
    "categoryAccountId" UUID NOT NULL,
    "recurrence" TEXT NOT NULL,
    "expectedPaise" INTEGER NOT NULL,
    "taxAssumptionBp" INTEGER NOT NULL DEFAULT 0,
    "dueDayOffset" INTEGER NOT NULL DEFAULT 0,
    "autoCreate" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringExpenseTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringOccurrence" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "occurrenceKey" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "expectedPaise" INTEGER NOT NULL,
    "status" "OccurrenceStatus" NOT NULL DEFAULT 'FORECAST',
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringOccurrence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Disbursement" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "legalEntityId" UUID NOT NULL,
    "purpose" "DisbursementPurpose" NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "fromAccountId" UUID NOT NULL,
    "expenseId" UUID,
    "vendorId" UUID,
    "payeeMembershipId" UUID,
    "payrollLineId" UUID,
    "reference" TEXT,
    "createdByMembershipId" UUID NOT NULL,
    "journalEntryId" UUID,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Disbursement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashHandover" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID,
    "fromAccountId" UUID NOT NULL,
    "toAccountId" UUID NOT NULL,
    "periodFrom" TIMESTAMP(3) NOT NULL,
    "periodTo" TIMESTAMP(3) NOT NULL,
    "expectedPaise" INTEGER NOT NULL,
    "countedPaise" INTEGER NOT NULL,
    "denominations" JSONB,
    "variancePaise" INTEGER NOT NULL,
    "status" "HandoverStatus" NOT NULL DEFAULT 'INITIATED',
    "initiatedByMembershipId" UUID NOT NULL,
    "acknowledgedByMembershipId" UUID,
    "acknowledgedAt" TIMESTAMP(3),
    "disputeNote" TEXT,
    "journalEntryId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CashHandover_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transfer" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "legalEntityId" UUID NOT NULL,
    "fromAccountId" UUID NOT NULL,
    "toAccountId" UUID NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "transferDate" DATE NOT NULL,
    "reference" TEXT,
    "createdByMembershipId" UUID NOT NULL,
    "journalEntryId" UUID,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankStatementImport" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "fileSha256" TEXT NOT NULL,
    "periodFrom" DATE NOT NULL,
    "periodTo" DATE NOT NULL,
    "closingBalancePaise" INTEGER NOT NULL,
    "importedByMembershipId" UUID NOT NULL,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankStatementImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankStatementLine" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "importId" UUID NOT NULL,
    "txnDate" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "bankRef" TEXT,
    "lineHash" TEXT NOT NULL,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankStatementLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReconciliationMatch" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "statementLineId" UUID NOT NULL,
    "journalLineId" UUID NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "confidence" INTEGER,
    "confirmedByMembershipId" UUID NOT NULL,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReconciliationMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffProfile" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "legalEntityId" UUID NOT NULL,
    "designation" TEXT NOT NULL,
    "payBasis" "PayBasis" NOT NULL,
    "payRatePaise" INTEGER NOT NULL,
    "joiningDate" DATE NOT NULL,
    "leavingDate" DATE,
    "bankDetailsRef" TEXT,
    "statutory" JSONB,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shift" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "isWeeklyOff" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnsiteChallenge" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "codeHash" TEXT NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3) NOT NULL,
    "displayDevice" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnsiteChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceEvent" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "shiftId" UUID,
    "type" "AttendanceEventType" NOT NULL,
    "serverAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deviceAt" TIMESTAMP(3),
    "sessionId" TEXT,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "accuracyM" INTEGER,
    "fixAgeSeconds" INTEGER,
    "challengeId" UUID,
    "selfieMediaId" UUID,
    "queuedOffline" BOOLEAN NOT NULL DEFAULT false,
    "verification" "VerificationState" NOT NULL DEFAULT 'UNVERIFIED',
    "flags" TEXT[],
    "reviewedByMembershipId" UUID,
    "reviewedAt" TIMESTAMP(3),
    "requestKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttendanceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffRequest" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "kind" "StaffRequestKind" NOT NULL,
    "dateFrom" DATE NOT NULL,
    "dateTo" DATE NOT NULL,
    "minutes" INTEGER,
    "reason" TEXT NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "decidedByMembershipId" UUID,
    "decidedAt" TIMESTAMP(3),
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollPeriod" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "legalEntityId" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "status" "PayrollStatus" NOT NULL DEFAULT 'PREVIEW',
    "approvedByMembershipId" UUID,
    "lockedAt" TIMESTAMP(3),
    "journalEntryId" UUID,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollLine" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "scheduledDays" DECIMAL(6,2) NOT NULL,
    "verifiedDays" DECIMAL(6,2) NOT NULL,
    "leaveDays" DECIMAL(6,2) NOT NULL,
    "overtimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "grossPaise" INTEGER NOT NULL,
    "advancesRecoveredPaise" INTEGER NOT NULL DEFAULT 0,
    "reimbursementsPaise" INTEGER NOT NULL DEFAULT 0,
    "adjustments" JSONB,
    "deductionsPaise" INTEGER NOT NULL DEFAULT 0,
    "netPaise" INTEGER NOT NULL,
    "payslipStorageKey" TEXT,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewInvite" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReviewInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Review" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "bookingId" UUID,
    "contactId" UUID,
    "rating" INTEGER NOT NULL,
    "subRatings" JSONB,
    "body" TEXT,
    "authorDisplayName" TEXT NOT NULL,
    "publicationConsent" BOOLEAN NOT NULL DEFAULT false,
    "state" "ReviewState" NOT NULL DEFAULT 'NEW',
    "publishState" "PublishState" NOT NULL DEFAULT 'NOT_ELIGIBLE',
    "approvedByMembershipId" UUID,
    "publishedAt" TIMESTAMP(3),
    "redactedBody" TEXT,
    "improvementTaskId" UUID,
    "responseBody" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExportTarget" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "legalEntityId" UUID,
    "name" TEXT NOT NULL,
    "spreadsheetId" TEXT NOT NULL,
    "tabs" TEXT[],
    "includesRestricted" BOOLEAN NOT NULL DEFAULT false,
    "configuredByMembershipId" UUID NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExportTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExportRun" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "targetId" UUID NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "revision" INTEGER NOT NULL,
    "rowsUpserted" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "finishedAt" TIMESTAMP(3),
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExportRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExportRecord" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "targetId" UUID NOT NULL,
    "tab" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "rowHash" TEXT NOT NULL,
    "lastExportedAt" TIMESTAMP(3) NOT NULL,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExportRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Organization_slug_key" ON "Organization"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE INDEX "WebhookEvent_processedAt_idx" ON "WebhookEvent"("processedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_provider_eventId_key" ON "WebhookEvent"("provider", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "LegalEntity_organizationId_id_key" ON "LegalEntity"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Property_organizationId_id_key" ON "Property"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Property_organizationId_slug_key" ON "Property"("organizationId", "slug");

-- CreateIndex
CREATE INDEX "PropertyEntityPeriod_propertyId_idx" ON "PropertyEntityPeriod"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Role_organizationId_id_key" ON "Role"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Role_organizationId_key_key" ON "Role"("organizationId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_organizationId_id_key" ON "Membership"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_organizationId_userId_key" ON "Membership"("organizationId", "userId");

-- CreateIndex
CREATE INDEX "MembershipProperty_propertyId_idx" ON "MembershipProperty"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "MembershipProperty_membershipId_propertyId_key" ON "MembershipProperty"("membershipId", "propertyId");

-- CreateIndex
CREATE INDEX "AuditLog_organizationId_entityType_entityId_idx" ON "AuditLog"("organizationId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_organizationId_createdAt_idx" ON "AuditLog"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_organizationId_propertyId_idx" ON "AuditLog"("organizationId", "propertyId");

-- CreateIndex
CREATE INDEX "SupportAccessGrant_organizationId_idx" ON "SupportAccessGrant"("organizationId");

-- CreateIndex
CREATE INDEX "SupportAccessGrant_organizationId_propertyId_idx" ON "SupportAccessGrant"("organizationId", "propertyId");

-- CreateIndex
CREATE INDEX "DecisionRecord_organizationId_propertyId_idx" ON "DecisionRecord"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "DecisionRecord_organizationId_code_key" ON "DecisionRecord"("organizationId", "code");

-- CreateIndex
CREATE INDEX "NumberSequence_organizationId_propertyId_idx" ON "NumberSequence"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "NumberSequence_organizationId_key_key" ON "NumberSequence"("organizationId", "key");

-- CreateIndex
CREATE INDEX "IdempotencyKey_organizationId_propertyId_idx" ON "IdempotencyKey"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyKey_organizationId_key_key" ON "IdempotencyKey"("organizationId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "Page_propertyId_slug_key" ON "Page"("propertyId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_storageKey_key" ON "MediaAsset"("storageKey");

-- CreateIndex
CREATE INDEX "MediaAsset_propertyId_sha256_idx" ON "MediaAsset"("propertyId", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_propertyId_id_key" ON "MediaAsset"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Amenity_propertyId_id_key" ON "Amenity"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Amenity_propertyId_name_key" ON "Amenity"("propertyId", "name");

-- CreateIndex
CREATE INDEX "ProductAmenity_propertyId_idx" ON "ProductAmenity"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductAmenity_productId_amenityId_key" ON "ProductAmenity"("productId", "amenityId");

-- CreateIndex
CREATE INDEX "Faq_propertyId_idx" ON "Faq"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Policy_propertyId_id_key" ON "Policy"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Policy_propertyId_kind_version_key" ON "Policy"("propertyId", "kind", "version");

-- CreateIndex
CREATE UNIQUE INDEX "Unit_propertyId_id_key" ON "Unit"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Unit_propertyId_code_key" ON "Unit"("propertyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Product_propertyId_id_key" ON "Product"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Product_propertyId_slug_key" ON "Product"("propertyId", "slug");

-- CreateIndex
CREATE INDEX "ProductUnit_propertyId_idx" ON "ProductUnit"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductUnit_productId_unitId_key" ON "ProductUnit"("productId", "unitId");

-- CreateIndex
CREATE INDEX "ResourceClaim_propertyId_unitId_startAt_idx" ON "ResourceClaim"("propertyId", "unitId", "startAt");

-- CreateIndex
CREATE INDEX "ResourceClaim_active_holdExpiresAt_idx" ON "ResourceClaim"("active", "holdExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryBlock_propertyId_id_key" ON "InventoryBlock"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelConnector_exportToken_key" ON "ChannelConnector"("exportToken");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelConnector_propertyId_id_key" ON "ChannelConnector"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelConnector_propertyId_channel_productId_key" ON "ChannelConnector"("propertyId", "channel", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelReservation_propertyId_bookingId_key" ON "ChannelReservation"("propertyId", "bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelReservation_propertyId_id_key" ON "ChannelReservation"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelReservation_connectorId_externalId_key" ON "ChannelReservation"("connectorId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "MealPlanDef_propertyId_id_key" ON "MealPlanDef"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MealPlanDef_propertyId_code_key" ON "MealPlanDef"("propertyId", "code");

-- CreateIndex
CREATE INDEX "AgeBand_propertyId_idx" ON "AgeBand"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "RatePlan_propertyId_id_key" ON "RatePlan"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RatePlan_propertyId_code_key" ON "RatePlan"("propertyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Season_propertyId_id_key" ON "Season"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SeasonRate_propertyId_seasonId_ratePlanId_key" ON "SeasonRate"("propertyId", "seasonId", "ratePlanId");

-- CreateIndex
CREATE INDEX "DailyRate_propertyId_idx" ON "DailyRate"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "DailyRate_ratePlanId_date_key" ON "DailyRate"("ratePlanId", "date");

-- CreateIndex
CREATE INDEX "PricingRule_propertyId_idx" ON "PricingRule"("propertyId");

-- CreateIndex
CREATE INDEX "TaxProfile_organizationId_propertyId_idx" ON "TaxProfile"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "TaxProfile_organizationId_id_key" ON "TaxProfile"("organizationId", "id");

-- CreateIndex
CREATE INDEX "TaxRule_organizationId_idx" ON "TaxRule"("organizationId");

-- CreateIndex
CREATE INDEX "TaxRule_organizationId_propertyId_idx" ON "TaxRule"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "AddOn_propertyId_id_key" ON "AddOn"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Coupon_propertyId_id_key" ON "Coupon"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Coupon_propertyId_code_key" ON "Coupon"("propertyId", "code");

-- CreateIndex
CREATE INDEX "CouponRedemption_propertyId_idx" ON "CouponRedemption"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "CouponRedemption_bookingId_couponId_key" ON "CouponRedemption"("bookingId", "couponId");

-- CreateIndex
CREATE UNIQUE INDEX "Quote_propertyId_id_key" ON "Quote"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Quote_quoteGroupId_version_key" ON "Quote"("quoteGroupId", "version");

-- CreateIndex
CREATE INDEX "QuoteLine_propertyId_idx" ON "QuoteLine"("propertyId");

-- CreateIndex
CREATE INDEX "Contact_organizationId_email_idx" ON "Contact"("organizationId", "email");

-- CreateIndex
CREATE INDEX "Contact_organizationId_propertyId_idx" ON "Contact"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Contact_organizationId_id_key" ON "Contact"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Contact_organizationId_phoneE164_key" ON "Contact"("organizationId", "phoneE164");

-- CreateIndex
CREATE UNIQUE INDEX "Contact_authUserId_organizationId_key" ON "Contact"("authUserId", "organizationId");

-- CreateIndex
CREATE INDEX "ContactConsent_contactId_purpose_idx" ON "ContactConsent"("contactId", "purpose");

-- CreateIndex
CREATE INDEX "ContactConsent_organizationId_idx" ON "ContactConsent"("organizationId");

-- CreateIndex
CREATE INDEX "ContactConsent_organizationId_propertyId_idx" ON "ContactConsent"("organizationId", "propertyId");

-- CreateIndex
CREATE INDEX "ContactNote_organizationId_idx" ON "ContactNote"("organizationId");

-- CreateIndex
CREATE INDEX "ContactNote_organizationId_propertyId_idx" ON "ContactNote"("organizationId", "propertyId");

-- CreateIndex
CREATE INDEX "Enquiry_organizationId_status_nextFollowUpAt_idx" ON "Enquiry"("organizationId", "status", "nextFollowUpAt");

-- CreateIndex
CREATE INDEX "Enquiry_organizationId_propertyId_idx" ON "Enquiry"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Enquiry_organizationId_id_key" ON "Enquiry"("organizationId", "id");

-- CreateIndex
CREATE INDEX "EnquiryDate_organizationId_startDate_endDate_idx" ON "EnquiryDate"("organizationId", "startDate", "endDate");

-- CreateIndex
CREATE INDEX "EnquiryDate_organizationId_propertyId_idx" ON "EnquiryDate"("organizationId", "propertyId");

-- CreateIndex
CREATE INDEX "Message_organizationId_contactId_createdAt_idx" ON "Message"("organizationId", "contactId", "createdAt");

-- CreateIndex
CREATE INDEX "Message_organizationId_bookingId_idx" ON "Message"("organizationId", "bookingId");

-- CreateIndex
CREATE INDEX "Message_organizationId_propertyId_idx" ON "Message"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Message_organizationId_provider_providerMessageId_key" ON "Message"("organizationId", "provider", "providerMessageId");

-- CreateIndex
CREATE INDEX "ImportBatch_organizationId_propertyId_idx" ON "ImportBatch"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "ImportBatch_organizationId_id_key" ON "ImportBatch"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ImportBatch_organizationId_fileSha256_kind_key" ON "ImportBatch"("organizationId", "fileSha256", "kind");

-- CreateIndex
CREATE INDEX "ImportRow_organizationId_idx" ON "ImportRow"("organizationId");

-- CreateIndex
CREATE INDEX "ImportRow_organizationId_propertyId_idx" ON "ImportRow"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "ImportRow_batchId_rowNumber_key" ON "ImportRow"("batchId", "rowNumber");

-- CreateIndex
CREATE INDEX "DataRequest_organizationId_idx" ON "DataRequest"("organizationId");

-- CreateIndex
CREATE INDEX "DataRequest_organizationId_propertyId_idx" ON "DataRequest"("organizationId", "propertyId");

-- CreateIndex
CREATE INDEX "Booking_propertyId_status_startAt_idx" ON "Booking"("propertyId", "status", "startAt");

-- CreateIndex
CREATE INDEX "Booking_propertyId_startAt_endAt_idx" ON "Booking"("propertyId", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "Booking_organizationId_contactId_idx" ON "Booking"("organizationId", "contactId");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_propertyId_id_key" ON "Booking"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_propertyId_quoteId_key" ON "Booking"("propertyId", "quoteId");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_propertyId_code_key" ON "Booking"("propertyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "BookingProduct_propertyId_id_key" ON "BookingProduct"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "BookingGuest_propertyId_id_key" ON "BookingGuest"("propertyId", "id");

-- CreateIndex
CREATE INDEX "GuestIdDocument_propertyId_idx" ON "GuestIdDocument"("propertyId");

-- CreateIndex
CREATE INDEX "ForeignGuestReport_propertyId_idx" ON "ForeignGuestReport"("propertyId");

-- CreateIndex
CREATE INDEX "BookingStatusHistory_propertyId_idx" ON "BookingStatusHistory"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Folio_propertyId_id_key" ON "Folio"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Folio_bookingId_kind_key" ON "Folio"("bookingId", "kind");

-- CreateIndex
CREATE INDEX "FolioLine_folioId_idx" ON "FolioLine"("folioId");

-- CreateIndex
CREATE UNIQUE INDEX "FolioLine_propertyId_id_key" ON "FolioLine"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FolioLine_propertyId_sourceType_sourceId_key" ON "FolioLine"("propertyId", "sourceType", "sourceId");

-- CreateIndex
CREATE INDEX "ServiceRequest_propertyId_idx" ON "ServiceRequest"("propertyId");

-- CreateIndex
CREATE INDEX "PaymentProviderAccount_organizationId_propertyId_idx" ON "PaymentProviderAccount"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentProviderAccount_organizationId_id_key" ON "PaymentProviderAccount"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentProviderAccount_provider_merchantId_key" ON "PaymentProviderAccount"("provider", "merchantId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentIntent_propertyId_id_key" ON "PaymentIntent"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentIntent_providerAccountId_providerOrderId_key" ON "PaymentIntent"("providerAccountId", "providerOrderId");

-- CreateIndex
CREATE INDEX "Receipt_propertyId_receivedAt_idx" ON "Receipt"("propertyId", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_propertyId_id_key" ON "Receipt"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_intentId_providerTxnId_key" ON "Receipt"("intentId", "providerTxnId");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_legalEntityId_receiptNumber_key" ON "Receipt"("legalEntityId", "receiptNumber");

-- CreateIndex
CREATE INDEX "ReceiptAllocation_propertyId_idx" ON "ReceiptAllocation"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_submissionKey_key" ON "Refund"("submissionKey");

-- CreateIndex
CREATE INDEX "Refund_propertyId_idx" ON "Refund"("propertyId");

-- CreateIndex
CREATE INDEX "Settlement_organizationId_propertyId_idx" ON "Settlement"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Settlement_organizationId_id_key" ON "Settlement"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Settlement_organizationId_kind_externalRef_key" ON "Settlement"("organizationId", "kind", "externalRef");

-- CreateIndex
CREATE INDEX "SettlementLine_organizationId_idx" ON "SettlementLine"("organizationId");

-- CreateIndex
CREATE INDEX "SettlementLine_organizationId_propertyId_idx" ON "SettlementLine"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_propertyId_id_key" ON "Invoice"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_legalEntityId_kind_series_number_key" ON "Invoice"("legalEntityId", "kind", "series", "number");

-- CreateIndex
CREATE INDEX "InvoiceLine_propertyId_idx" ON "InvoiceLine"("propertyId");

-- CreateIndex
CREATE INDEX "InvoiceReceiptLink_propertyId_idx" ON "InvoiceReceiptLink"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceReceiptLink_invoiceId_receiptId_key" ON "InvoiceReceiptLink"("invoiceId", "receiptId");

-- CreateIndex
CREATE INDEX "NotificationTemplate_organizationId_propertyId_idx" ON "NotificationTemplate"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationTemplate_organizationId_key_channel_locale_vers_key" ON "NotificationTemplate"("organizationId", "key", "channel", "locale", "version");

-- CreateIndex
CREATE INDEX "AutomationRule_organizationId_propertyId_idx" ON "AutomationRule"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "AutomationRule_organizationId_id_key" ON "AutomationRule"("organizationId", "id");

-- CreateIndex
CREATE INDEX "Notification_state_scheduledFor_idx" ON "Notification"("state", "scheduledFor");

-- CreateIndex
CREATE INDEX "Notification_organizationId_propertyId_idx" ON "Notification"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_organizationId_dedupeKey_key" ON "Notification"("organizationId", "dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "DigestRun_propertyId_digestDate_key" ON "DigestRun"("propertyId", "digestDate");

-- CreateIndex
CREATE UNIQUE INDEX "TaskTemplate_propertyId_id_key" ON "TaskTemplate"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistVersion_propertyId_id_key" ON "ChecklistVersion"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistVersion_templateId_version_key" ON "ChecklistVersion"("templateId", "version");

-- CreateIndex
CREATE INDEX "Task_propertyId_state_dueAt_idx" ON "Task"("propertyId", "state", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "Task_propertyId_id_key" ON "Task"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Task_propertyId_occurrenceKey_key" ON "Task"("propertyId", "occurrenceKey");

-- CreateIndex
CREATE INDEX "TaskEvidence_propertyId_idx" ON "TaskEvidence"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_propertyId_id_key" ON "Asset"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_propertyId_code_key" ON "Asset"("propertyId", "code");

-- CreateIndex
CREATE INDEX "AmcContract_propertyId_idx" ON "AmcContract"("propertyId");

-- CreateIndex
CREATE INDEX "MeterReading_propertyId_idx" ON "MeterReading"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkOrder_propertyId_id_key" ON "WorkOrder"("propertyId", "id");

-- CreateIndex
CREATE INDEX "StockItem_organizationId_propertyId_idx" ON "StockItem"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "StockItem_organizationId_id_key" ON "StockItem"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "StockItem_organizationId_name_key" ON "StockItem"("organizationId", "name");

-- CreateIndex
CREATE INDEX "UnitConversion_organizationId_idx" ON "UnitConversion"("organizationId");

-- CreateIndex
CREATE INDEX "UnitConversion_organizationId_propertyId_idx" ON "UnitConversion"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "UnitConversion_stockItemId_unitLabel_key" ON "UnitConversion"("stockItemId", "unitLabel");

-- CreateIndex
CREATE UNIQUE INDEX "StockLocation_propertyId_id_key" ON "StockLocation"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "StockLocation_propertyId_name_key" ON "StockLocation"("propertyId", "name");

-- CreateIndex
CREATE INDEX "StockLevelRule_propertyId_idx" ON "StockLevelRule"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "StockLevelRule_stockItemId_locationId_key" ON "StockLevelRule"("stockItemId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "StockBatch_propertyId_id_key" ON "StockBatch"("propertyId", "id");

-- CreateIndex
CREATE INDEX "StockMovement_propertyId_stockItemId_locationId_occurredAt_idx" ON "StockMovement"("propertyId", "stockItemId", "locationId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_propertyId_requestKey_key" ON "StockMovement"("propertyId", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "StockCount_propertyId_id_key" ON "StockCount"("propertyId", "id");

-- CreateIndex
CREATE INDEX "StockCountLine_propertyId_idx" ON "StockCountLine"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_propertyId_id_key" ON "PurchaseOrder"("propertyId", "id");

-- CreateIndex
CREATE INDEX "PurchaseOrderLine_propertyId_idx" ON "PurchaseOrderLine"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "GoodsReceipt_propertyId_id_key" ON "GoodsReceipt"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "GoodsReceiptLine_propertyId_id_key" ON "GoodsReceiptLine"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MenuItem_propertyId_id_key" ON "MenuItem"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Recipe_propertyId_id_key" ON "Recipe"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Recipe_menuItemId_version_key" ON "Recipe"("menuItemId", "version");

-- CreateIndex
CREATE INDEX "RecipeLine_propertyId_idx" ON "RecipeLine"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "FixedMenu_propertyId_date_mealType_key" ON "FixedMenu"("propertyId", "date", "mealType");

-- CreateIndex
CREATE INDEX "MealService_propertyId_date_idx" ON "MealService"("propertyId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "MealService_propertyId_id_key" ON "MealService"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MealService_propertyId_date_mealType_population_bookingId_key" ON "MealService"("propertyId", "date", "mealType", "population", "bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "KitchenOrder_propertyId_id_key" ON "KitchenOrder"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "KitchenOrder_propertyId_requestKey_key" ON "KitchenOrder"("propertyId", "requestKey");

-- CreateIndex
CREATE INDEX "KitchenOrderItem_propertyId_idx" ON "KitchenOrderItem"("propertyId");

-- CreateIndex
CREATE INDEX "Vendor_organizationId_propertyId_idx" ON "Vendor"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Vendor_organizationId_id_key" ON "Vendor"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Vendor_organizationId_name_key" ON "Vendor"("organizationId", "name");

-- CreateIndex
CREATE INDEX "LedgerAccount_organizationId_propertyId_idx" ON "LedgerAccount"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccount_organizationId_id_key" ON "LedgerAccount"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccount_legalEntityId_code_key" ON "LedgerAccount"("legalEntityId", "code");

-- CreateIndex
CREATE INDEX "JournalEntry_legalEntityId_effectiveDate_idx" ON "JournalEntry"("legalEntityId", "effectiveDate");

-- CreateIndex
CREATE INDEX "JournalEntry_organizationId_propertyId_idx" ON "JournalEntry"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_organizationId_id_key" ON "JournalEntry"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_organizationId_reversesId_key" ON "JournalEntry"("organizationId", "reversesId");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_legalEntityId_number_key" ON "JournalEntry"("legalEntityId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_organizationId_sourceType_sourceId_key" ON "JournalEntry"("organizationId", "sourceType", "sourceId");

-- CreateIndex
CREATE INDEX "JournalLine_organizationId_accountId_journalEntryId_idx" ON "JournalLine"("organizationId", "accountId", "journalEntryId");

-- CreateIndex
CREATE INDEX "JournalLine_organizationId_propertyId_idx" ON "JournalLine"("organizationId", "propertyId");

-- CreateIndex
CREATE INDEX "JournalLine_organizationId_bookingId_idx" ON "JournalLine"("organizationId", "bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "JournalLine_organizationId_id_key" ON "JournalLine"("organizationId", "id");

-- CreateIndex
CREATE INDEX "FiscalPeriod_organizationId_idx" ON "FiscalPeriod"("organizationId");

-- CreateIndex
CREATE INDEX "FiscalPeriod_organizationId_propertyId_idx" ON "FiscalPeriod"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "FiscalPeriod_legalEntityId_month_key" ON "FiscalPeriod"("legalEntityId", "month");

-- CreateIndex
CREATE INDEX "AllocationRule_organizationId_propertyId_idx" ON "AllocationRule"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "AllocationRule_organizationId_id_key" ON "AllocationRule"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AllocationRule_organizationId_name_version_key" ON "AllocationRule"("organizationId", "name", "version");

-- CreateIndex
CREATE INDEX "Expense_organizationId_status_idx" ON "Expense"("organizationId", "status");

-- CreateIndex
CREATE INDEX "Expense_organizationId_vendorId_billRef_idx" ON "Expense"("organizationId", "vendorId", "billRef");

-- CreateIndex
CREATE INDEX "Expense_organizationId_propertyId_idx" ON "Expense"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_organizationId_id_key" ON "Expense"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_organizationId_occurrenceId_key" ON "Expense"("organizationId", "occurrenceId");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_organizationId_requestKey_key" ON "Expense"("organizationId", "requestKey");

-- CreateIndex
CREATE INDEX "ExpenseAllocation_organizationId_idx" ON "ExpenseAllocation"("organizationId");

-- CreateIndex
CREATE INDEX "ExpenseAllocation_organizationId_propertyId_idx" ON "ExpenseAllocation"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseAllocation_expenseId_propertyId_key" ON "ExpenseAllocation"("expenseId", "propertyId");

-- CreateIndex
CREATE INDEX "RecurringExpenseTemplate_organizationId_propertyId_idx" ON "RecurringExpenseTemplate"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "RecurringExpenseTemplate_organizationId_id_key" ON "RecurringExpenseTemplate"("organizationId", "id");

-- CreateIndex
CREATE INDEX "RecurringOccurrence_organizationId_propertyId_idx" ON "RecurringOccurrence"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "RecurringOccurrence_organizationId_id_key" ON "RecurringOccurrence"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RecurringOccurrence_organizationId_occurrenceKey_key" ON "RecurringOccurrence"("organizationId", "occurrenceKey");

-- CreateIndex
CREATE INDEX "Disbursement_organizationId_idx" ON "Disbursement"("organizationId");

-- CreateIndex
CREATE INDEX "Disbursement_organizationId_propertyId_idx" ON "Disbursement"("organizationId", "propertyId");

-- CreateIndex
CREATE INDEX "CashHandover_organizationId_idx" ON "CashHandover"("organizationId");

-- CreateIndex
CREATE INDEX "CashHandover_organizationId_propertyId_idx" ON "CashHandover"("organizationId", "propertyId");

-- CreateIndex
CREATE INDEX "Transfer_organizationId_idx" ON "Transfer"("organizationId");

-- CreateIndex
CREATE INDEX "Transfer_organizationId_propertyId_idx" ON "Transfer"("organizationId", "propertyId");

-- CreateIndex
CREATE INDEX "BankStatementImport_organizationId_propertyId_idx" ON "BankStatementImport"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "BankStatementImport_organizationId_id_key" ON "BankStatementImport"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "BankStatementImport_accountId_fileSha256_key" ON "BankStatementImport"("accountId", "fileSha256");

-- CreateIndex
CREATE INDEX "BankStatementLine_organizationId_propertyId_idx" ON "BankStatementLine"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "BankStatementLine_organizationId_id_key" ON "BankStatementLine"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "BankStatementLine_importId_lineHash_key" ON "BankStatementLine"("importId", "lineHash");

-- CreateIndex
CREATE INDEX "ReconciliationMatch_organizationId_idx" ON "ReconciliationMatch"("organizationId");

-- CreateIndex
CREATE INDEX "ReconciliationMatch_organizationId_propertyId_idx" ON "ReconciliationMatch"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "ReconciliationMatch_statementLineId_journalLineId_key" ON "ReconciliationMatch"("statementLineId", "journalLineId");

-- CreateIndex
CREATE INDEX "StaffProfile_organizationId_propertyId_idx" ON "StaffProfile"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "StaffProfile_organizationId_membershipId_key" ON "StaffProfile"("organizationId", "membershipId");

-- CreateIndex
CREATE UNIQUE INDEX "Shift_propertyId_id_key" ON "Shift"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Shift_membershipId_date_startAt_key" ON "Shift"("membershipId", "date", "startAt");

-- CreateIndex
CREATE INDEX "OnsiteChallenge_propertyId_validTo_idx" ON "OnsiteChallenge"("propertyId", "validTo");

-- CreateIndex
CREATE UNIQUE INDEX "OnsiteChallenge_propertyId_id_key" ON "OnsiteChallenge"("propertyId", "id");

-- CreateIndex
CREATE INDEX "AttendanceEvent_membershipId_serverAt_idx" ON "AttendanceEvent"("membershipId", "serverAt");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceEvent_propertyId_requestKey_key" ON "AttendanceEvent"("propertyId", "requestKey");

-- CreateIndex
CREATE INDEX "StaffRequest_organizationId_idx" ON "StaffRequest"("organizationId");

-- CreateIndex
CREATE INDEX "StaffRequest_organizationId_propertyId_idx" ON "StaffRequest"("organizationId", "propertyId");

-- CreateIndex
CREATE INDEX "PayrollPeriod_organizationId_propertyId_idx" ON "PayrollPeriod"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollPeriod_organizationId_id_key" ON "PayrollPeriod"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollPeriod_legalEntityId_month_key" ON "PayrollPeriod"("legalEntityId", "month");

-- CreateIndex
CREATE INDEX "PayrollLine_organizationId_idx" ON "PayrollLine"("organizationId");

-- CreateIndex
CREATE INDEX "PayrollLine_organizationId_propertyId_idx" ON "PayrollLine"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollLine_periodId_membershipId_key" ON "PayrollLine"("periodId", "membershipId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewInvite_tokenHash_key" ON "ReviewInvite"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewInvite_propertyId_bookingId_key" ON "ReviewInvite"("propertyId", "bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "Review_propertyId_bookingId_key" ON "Review"("propertyId", "bookingId");

-- CreateIndex
CREATE INDEX "ExportTarget_organizationId_propertyId_idx" ON "ExportTarget"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "ExportTarget_organizationId_id_key" ON "ExportTarget"("organizationId", "id");

-- CreateIndex
CREATE INDEX "ExportRun_organizationId_idx" ON "ExportRun"("organizationId");

-- CreateIndex
CREATE INDEX "ExportRun_organizationId_propertyId_idx" ON "ExportRun"("organizationId", "propertyId");

-- CreateIndex
CREATE INDEX "ExportRecord_organizationId_idx" ON "ExportRecord"("organizationId");

-- CreateIndex
CREATE INDEX "ExportRecord_organizationId_propertyId_idx" ON "ExportRecord"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "ExportRecord_targetId_tab_sourceType_sourceId_key" ON "ExportRecord"("targetId", "tab", "sourceType", "sourceId");

-- AddForeignKey
ALTER TABLE "LegalEntity" ADD CONSTRAINT "LegalEntity_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_organizationId_legalEntityId_fkey" FOREIGN KEY ("organizationId", "legalEntityId") REFERENCES "LegalEntity"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyEntityPeriod" ADD CONSTRAINT "PropertyEntityPeriod_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyEntityPeriod" ADD CONSTRAINT "PropertyEntityPeriod_organizationId_legalEntityId_fkey" FOREIGN KEY ("organizationId", "legalEntityId") REFERENCES "LegalEntity"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Role" ADD CONSTRAINT "Role_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_organizationId_roleId_fkey" FOREIGN KEY ("organizationId", "roleId") REFERENCES "Role"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipProperty" ADD CONSTRAINT "MembershipProperty_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipProperty" ADD CONSTRAINT "MembershipProperty_organizationId_membershipId_fkey" FOREIGN KEY ("organizationId", "membershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportAccessGrant" ADD CONSTRAINT "SupportAccessGrant_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportAccessGrant" ADD CONSTRAINT "SupportAccessGrant_operatorUserId_fkey" FOREIGN KEY ("operatorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportAccessGrant" ADD CONSTRAINT "SupportAccessGrant_organizationId_approvedByMembershipId_fkey" FOREIGN KEY ("organizationId", "approvedByMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportAccessGrant" ADD CONSTRAINT "SupportAccessGrant_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DecisionRecord" ADD CONSTRAINT "DecisionRecord_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DecisionRecord" ADD CONSTRAINT "DecisionRecord_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NumberSequence" ADD CONSTRAINT "NumberSequence_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NumberSequence" ADD CONSTRAINT "NumberSequence_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdempotencyKey" ADD CONSTRAINT "IdempotencyKey_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdempotencyKey" ADD CONSTRAINT "IdempotencyKey_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Page" ADD CONSTRAINT "Page_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_propertyId_productId_fkey" FOREIGN KEY ("propertyId", "productId") REFERENCES "Product"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Amenity" ADD CONSTRAINT "Amenity_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAmenity" ADD CONSTRAINT "ProductAmenity_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAmenity" ADD CONSTRAINT "ProductAmenity_propertyId_productId_fkey" FOREIGN KEY ("propertyId", "productId") REFERENCES "Product"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAmenity" ADD CONSTRAINT "ProductAmenity_propertyId_amenityId_fkey" FOREIGN KEY ("propertyId", "amenityId") REFERENCES "Amenity"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Faq" ADD CONSTRAINT "Faq_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Policy" ADD CONSTRAINT "Policy_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Unit" ADD CONSTRAINT "Unit_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductUnit" ADD CONSTRAINT "ProductUnit_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductUnit" ADD CONSTRAINT "ProductUnit_propertyId_productId_fkey" FOREIGN KEY ("propertyId", "productId") REFERENCES "Product"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductUnit" ADD CONSTRAINT "ProductUnit_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceClaim" ADD CONSTRAINT "ResourceClaim_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceClaim" ADD CONSTRAINT "ResourceClaim_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceClaim" ADD CONSTRAINT "ResourceClaim_propertyId_bookingProductId_fkey" FOREIGN KEY ("propertyId", "bookingProductId") REFERENCES "BookingProduct"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceClaim" ADD CONSTRAINT "ResourceClaim_propertyId_blockId_fkey" FOREIGN KEY ("propertyId", "blockId") REFERENCES "InventoryBlock"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceClaim" ADD CONSTRAINT "ResourceClaim_propertyId_channelReservationId_fkey" FOREIGN KEY ("propertyId", "channelReservationId") REFERENCES "ChannelReservation"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryBlock" ADD CONSTRAINT "InventoryBlock_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryBlock" ADD CONSTRAINT "InventoryBlock_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryBlock" ADD CONSTRAINT "InventoryBlock_propertyId_workOrderId_fkey" FOREIGN KEY ("propertyId", "workOrderId") REFERENCES "WorkOrder"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChannelConnector" ADD CONSTRAINT "ChannelConnector_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChannelConnector" ADD CONSTRAINT "ChannelConnector_propertyId_productId_fkey" FOREIGN KEY ("propertyId", "productId") REFERENCES "Product"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChannelReservation" ADD CONSTRAINT "ChannelReservation_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChannelReservation" ADD CONSTRAINT "ChannelReservation_propertyId_connectorId_fkey" FOREIGN KEY ("propertyId", "connectorId") REFERENCES "ChannelConnector"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChannelReservation" ADD CONSTRAINT "ChannelReservation_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MealPlanDef" ADD CONSTRAINT "MealPlanDef_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgeBand" ADD CONSTRAINT "AgeBand_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RatePlan" ADD CONSTRAINT "RatePlan_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RatePlan" ADD CONSTRAINT "RatePlan_propertyId_productId_fkey" FOREIGN KEY ("propertyId", "productId") REFERENCES "Product"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RatePlan" ADD CONSTRAINT "RatePlan_propertyId_mealPlanId_fkey" FOREIGN KEY ("propertyId", "mealPlanId") REFERENCES "MealPlanDef"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RatePlan" ADD CONSTRAINT "RatePlan_propertyId_cancellationPolicyId_fkey" FOREIGN KEY ("propertyId", "cancellationPolicyId") REFERENCES "Policy"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Season" ADD CONSTRAINT "Season_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonRate" ADD CONSTRAINT "SeasonRate_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonRate" ADD CONSTRAINT "SeasonRate_propertyId_seasonId_fkey" FOREIGN KEY ("propertyId", "seasonId") REFERENCES "Season"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonRate" ADD CONSTRAINT "SeasonRate_propertyId_ratePlanId_fkey" FOREIGN KEY ("propertyId", "ratePlanId") REFERENCES "RatePlan"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyRate" ADD CONSTRAINT "DailyRate_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyRate" ADD CONSTRAINT "DailyRate_propertyId_ratePlanId_fkey" FOREIGN KEY ("propertyId", "ratePlanId") REFERENCES "RatePlan"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PricingRule" ADD CONSTRAINT "PricingRule_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PricingRule" ADD CONSTRAINT "PricingRule_propertyId_ratePlanId_fkey" FOREIGN KEY ("propertyId", "ratePlanId") REFERENCES "RatePlan"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxProfile" ADD CONSTRAINT "TaxProfile_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxProfile" ADD CONSTRAINT "TaxProfile_organizationId_legalEntityId_fkey" FOREIGN KEY ("organizationId", "legalEntityId") REFERENCES "LegalEntity"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxProfile" ADD CONSTRAINT "TaxProfile_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxRule" ADD CONSTRAINT "TaxRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxRule" ADD CONSTRAINT "TaxRule_organizationId_taxProfileId_fkey" FOREIGN KEY ("organizationId", "taxProfileId") REFERENCES "TaxProfile"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxRule" ADD CONSTRAINT "TaxRule_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AddOn" ADD CONSTRAINT "AddOn_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_propertyId_couponId_fkey" FOREIGN KEY ("propertyId", "couponId") REFERENCES "Coupon"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_organizationId_enquiryId_fkey" FOREIGN KEY ("organizationId", "enquiryId") REFERENCES "Enquiry"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_organizationId_contactId_fkey" FOREIGN KEY ("organizationId", "contactId") REFERENCES "Contact"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteLine" ADD CONSTRAINT "QuoteLine_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteLine" ADD CONSTRAINT "QuoteLine_propertyId_quoteId_fkey" FOREIGN KEY ("propertyId", "quoteId") REFERENCES "Quote"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteLine" ADD CONSTRAINT "QuoteLine_propertyId_productId_fkey" FOREIGN KEY ("propertyId", "productId") REFERENCES "Product"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteLine" ADD CONSTRAINT "QuoteLine_propertyId_ratePlanId_fkey" FOREIGN KEY ("propertyId", "ratePlanId") REFERENCES "RatePlan"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteLine" ADD CONSTRAINT "QuoteLine_propertyId_addOnId_fkey" FOREIGN KEY ("propertyId", "addOnId") REFERENCES "AddOn"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_organizationId_mergedIntoId_fkey" FOREIGN KEY ("organizationId", "mergedIntoId") REFERENCES "Contact"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactConsent" ADD CONSTRAINT "ContactConsent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactConsent" ADD CONSTRAINT "ContactConsent_organizationId_contactId_fkey" FOREIGN KEY ("organizationId", "contactId") REFERENCES "Contact"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactConsent" ADD CONSTRAINT "ContactConsent_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactNote" ADD CONSTRAINT "ContactNote_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactNote" ADD CONSTRAINT "ContactNote_organizationId_contactId_fkey" FOREIGN KEY ("organizationId", "contactId") REFERENCES "Contact"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactNote" ADD CONSTRAINT "ContactNote_organizationId_authorMembershipId_fkey" FOREIGN KEY ("organizationId", "authorMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactNote" ADD CONSTRAINT "ContactNote_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enquiry" ADD CONSTRAINT "Enquiry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enquiry" ADD CONSTRAINT "Enquiry_organizationId_contactId_fkey" FOREIGN KEY ("organizationId", "contactId") REFERENCES "Contact"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enquiry" ADD CONSTRAINT "Enquiry_organizationId_assigneeMembershipId_fkey" FOREIGN KEY ("organizationId", "assigneeMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enquiry" ADD CONSTRAINT "Enquiry_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnquiryDate" ADD CONSTRAINT "EnquiryDate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnquiryDate" ADD CONSTRAINT "EnquiryDate_organizationId_enquiryId_fkey" FOREIGN KEY ("organizationId", "enquiryId") REFERENCES "Enquiry"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnquiryDate" ADD CONSTRAINT "EnquiryDate_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_organizationId_contactId_fkey" FOREIGN KEY ("organizationId", "contactId") REFERENCES "Contact"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_organizationId_enquiryId_fkey" FOREIGN KEY ("organizationId", "enquiryId") REFERENCES "Enquiry"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_organizationId_batchId_fkey" FOREIGN KEY ("organizationId", "batchId") REFERENCES "ImportBatch"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_organizationId_contactId_fkey" FOREIGN KEY ("organizationId", "contactId") REFERENCES "Contact"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_organizationId_contactId_fkey" FOREIGN KEY ("organizationId", "contactId") REFERENCES "Contact"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_organizationId_enquiryId_fkey" FOREIGN KEY ("organizationId", "enquiryId") REFERENCES "Enquiry"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_propertyId_quoteId_fkey" FOREIGN KEY ("propertyId", "quoteId") REFERENCES "Quote"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingProduct" ADD CONSTRAINT "BookingProduct_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingProduct" ADD CONSTRAINT "BookingProduct_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingProduct" ADD CONSTRAINT "BookingProduct_propertyId_productId_fkey" FOREIGN KEY ("propertyId", "productId") REFERENCES "Product"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingProduct" ADD CONSTRAINT "BookingProduct_propertyId_ratePlanId_fkey" FOREIGN KEY ("propertyId", "ratePlanId") REFERENCES "RatePlan"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingGuest" ADD CONSTRAINT "BookingGuest_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingGuest" ADD CONSTRAINT "BookingGuest_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestIdDocument" ADD CONSTRAINT "GuestIdDocument_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestIdDocument" ADD CONSTRAINT "GuestIdDocument_propertyId_bookingGuestId_fkey" FOREIGN KEY ("propertyId", "bookingGuestId") REFERENCES "BookingGuest"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestIdDocument" ADD CONSTRAINT "GuestIdDocument_propertyId_mediaId_fkey" FOREIGN KEY ("propertyId", "mediaId") REFERENCES "MediaAsset"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ForeignGuestReport" ADD CONSTRAINT "ForeignGuestReport_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ForeignGuestReport" ADD CONSTRAINT "ForeignGuestReport_propertyId_bookingGuestId_fkey" FOREIGN KEY ("propertyId", "bookingGuestId") REFERENCES "BookingGuest"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingStatusHistory" ADD CONSTRAINT "BookingStatusHistory_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingStatusHistory" ADD CONSTRAINT "BookingStatusHistory_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folio" ADD CONSTRAINT "Folio_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folio" ADD CONSTRAINT "Folio_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FolioLine" ADD CONSTRAINT "FolioLine_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FolioLine" ADD CONSTRAINT "FolioLine_propertyId_folioId_fkey" FOREIGN KEY ("propertyId", "folioId") REFERENCES "Folio"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_propertyId_taskId_fkey" FOREIGN KEY ("propertyId", "taskId") REFERENCES "Task"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentProviderAccount" ADD CONSTRAINT "PaymentProviderAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentProviderAccount" ADD CONSTRAINT "PaymentProviderAccount_organizationId_legalEntityId_fkey" FOREIGN KEY ("organizationId", "legalEntityId") REFERENCES "LegalEntity"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentProviderAccount" ADD CONSTRAINT "PaymentProviderAccount_organizationId_ledgerAccountId_fkey" FOREIGN KEY ("organizationId", "ledgerAccountId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentProviderAccount" ADD CONSTRAINT "PaymentProviderAccount_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentIntent" ADD CONSTRAINT "PaymentIntent_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentIntent" ADD CONSTRAINT "PaymentIntent_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentIntent" ADD CONSTRAINT "PaymentIntent_organizationId_providerAccountId_fkey" FOREIGN KEY ("organizationId", "providerAccountId") REFERENCES "PaymentProviderAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_organizationId_legalEntityId_fkey" FOREIGN KEY ("organizationId", "legalEntityId") REFERENCES "LegalEntity"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_organizationId_contactId_fkey" FOREIGN KEY ("organizationId", "contactId") REFERENCES "Contact"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_propertyId_intentId_fkey" FOREIGN KEY ("propertyId", "intentId") REFERENCES "PaymentIntent"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_organizationId_depositAccountId_fkey" FOREIGN KEY ("organizationId", "depositAccountId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_propertyId_attachmentId_fkey" FOREIGN KEY ("propertyId", "attachmentId") REFERENCES "MediaAsset"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_organizationId_enteredByMembershipId_fkey" FOREIGN KEY ("organizationId", "enteredByMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_organizationId_verifiedByMembershipId_fkey" FOREIGN KEY ("organizationId", "verifiedByMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_organizationId_journalEntryId_fkey" FOREIGN KEY ("organizationId", "journalEntryId") REFERENCES "JournalEntry"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptAllocation" ADD CONSTRAINT "ReceiptAllocation_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptAllocation" ADD CONSTRAINT "ReceiptAllocation_propertyId_receiptId_fkey" FOREIGN KEY ("propertyId", "receiptId") REFERENCES "Receipt"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptAllocation" ADD CONSTRAINT "ReceiptAllocation_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptAllocation" ADD CONSTRAINT "ReceiptAllocation_propertyId_folioId_fkey" FOREIGN KEY ("propertyId", "folioId") REFERENCES "Folio"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_propertyId_receiptId_fkey" FOREIGN KEY ("propertyId", "receiptId") REFERENCES "Receipt"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_organizationId_approvedByMembershipId_fkey" FOREIGN KEY ("organizationId", "approvedByMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_organizationId_paidFromAccountId_fkey" FOREIGN KEY ("organizationId", "paidFromAccountId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_organizationId_journalEntryId_fkey" FOREIGN KEY ("organizationId", "journalEntryId") REFERENCES "JournalEntry"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_organizationId_providerAccountId_fkey" FOREIGN KEY ("organizationId", "providerAccountId") REFERENCES "PaymentProviderAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_organizationId_bankAccountId_fkey" FOREIGN KEY ("organizationId", "bankAccountId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_organizationId_journalEntryId_fkey" FOREIGN KEY ("organizationId", "journalEntryId") REFERENCES "JournalEntry"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementLine" ADD CONSTRAINT "SettlementLine_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementLine" ADD CONSTRAINT "SettlementLine_organizationId_settlementId_fkey" FOREIGN KEY ("organizationId", "settlementId") REFERENCES "Settlement"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementLine" ADD CONSTRAINT "SettlementLine_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_organizationId_legalEntityId_fkey" FOREIGN KEY ("organizationId", "legalEntityId") REFERENCES "LegalEntity"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_propertyId_originalInvoiceId_fkey" FOREIGN KEY ("propertyId", "originalInvoiceId") REFERENCES "Invoice"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_propertyId_invoiceId_fkey" FOREIGN KEY ("propertyId", "invoiceId") REFERENCES "Invoice"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_propertyId_folioLineId_fkey" FOREIGN KEY ("propertyId", "folioLineId") REFERENCES "FolioLine"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceReceiptLink" ADD CONSTRAINT "InvoiceReceiptLink_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceReceiptLink" ADD CONSTRAINT "InvoiceReceiptLink_propertyId_invoiceId_fkey" FOREIGN KEY ("propertyId", "invoiceId") REFERENCES "Invoice"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceReceiptLink" ADD CONSTRAINT "InvoiceReceiptLink_propertyId_receiptId_fkey" FOREIGN KEY ("propertyId", "receiptId") REFERENCES "Receipt"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationTemplate" ADD CONSTRAINT "NotificationTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationTemplate" ADD CONSTRAINT "NotificationTemplate_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationRule" ADD CONSTRAINT "AutomationRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationRule" ADD CONSTRAINT "AutomationRule_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_organizationId_ruleId_fkey" FOREIGN KEY ("organizationId", "ruleId") REFERENCES "AutomationRule"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DigestRun" ADD CONSTRAINT "DigestRun_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplate" ADD CONSTRAINT "TaskTemplate_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplate" ADD CONSTRAINT "TaskTemplate_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplate" ADD CONSTRAINT "TaskTemplate_propertyId_assetId_fkey" FOREIGN KEY ("propertyId", "assetId") REFERENCES "Asset"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplate" ADD CONSTRAINT "TaskTemplate_organizationId_roleId_fkey" FOREIGN KEY ("organizationId", "roleId") REFERENCES "Role"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistVersion" ADD CONSTRAINT "ChecklistVersion_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistVersion" ADD CONSTRAINT "ChecklistVersion_propertyId_templateId_fkey" FOREIGN KEY ("propertyId", "templateId") REFERENCES "TaskTemplate"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_propertyId_templateId_fkey" FOREIGN KEY ("propertyId", "templateId") REFERENCES "TaskTemplate"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_propertyId_checklistVersionId_fkey" FOREIGN KEY ("propertyId", "checklistVersionId") REFERENCES "ChecklistVersion"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_propertyId_assetId_fkey" FOREIGN KEY ("propertyId", "assetId") REFERENCES "Asset"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_propertyId_workOrderId_fkey" FOREIGN KEY ("propertyId", "workOrderId") REFERENCES "WorkOrder"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_organizationId_assigneeMembershipId_fkey" FOREIGN KEY ("organizationId", "assigneeMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_organizationId_verifierMembershipId_fkey" FOREIGN KEY ("organizationId", "verifierMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskEvidence" ADD CONSTRAINT "TaskEvidence_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskEvidence" ADD CONSTRAINT "TaskEvidence_propertyId_taskId_fkey" FOREIGN KEY ("propertyId", "taskId") REFERENCES "Task"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskEvidence" ADD CONSTRAINT "TaskEvidence_propertyId_mediaId_fkey" FOREIGN KEY ("propertyId", "mediaId") REFERENCES "MediaAsset"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_organizationId_vendorId_fkey" FOREIGN KEY ("organizationId", "vendorId") REFERENCES "Vendor"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AmcContract" ADD CONSTRAINT "AmcContract_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AmcContract" ADD CONSTRAINT "AmcContract_propertyId_assetId_fkey" FOREIGN KEY ("propertyId", "assetId") REFERENCES "Asset"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AmcContract" ADD CONSTRAINT "AmcContract_organizationId_vendorId_fkey" FOREIGN KEY ("organizationId", "vendorId") REFERENCES "Vendor"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeterReading" ADD CONSTRAINT "MeterReading_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeterReading" ADD CONSTRAINT "MeterReading_propertyId_assetId_fkey" FOREIGN KEY ("propertyId", "assetId") REFERENCES "Asset"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_propertyId_assetId_fkey" FOREIGN KEY ("propertyId", "assetId") REFERENCES "Asset"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_organizationId_vendorId_fkey" FOREIGN KEY ("organizationId", "vendorId") REFERENCES "Vendor"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_organizationId_ownerMembershipId_fkey" FOREIGN KEY ("organizationId", "ownerMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockItem" ADD CONSTRAINT "StockItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockItem" ADD CONSTRAINT "StockItem_organizationId_defaultVendorId_fkey" FOREIGN KEY ("organizationId", "defaultVendorId") REFERENCES "Vendor"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockItem" ADD CONSTRAINT "StockItem_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitConversion" ADD CONSTRAINT "UnitConversion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitConversion" ADD CONSTRAINT "UnitConversion_organizationId_stockItemId_fkey" FOREIGN KEY ("organizationId", "stockItemId") REFERENCES "StockItem"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitConversion" ADD CONSTRAINT "UnitConversion_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLocation" ADD CONSTRAINT "StockLocation_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLevelRule" ADD CONSTRAINT "StockLevelRule_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLevelRule" ADD CONSTRAINT "StockLevelRule_organizationId_stockItemId_fkey" FOREIGN KEY ("organizationId", "stockItemId") REFERENCES "StockItem"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLevelRule" ADD CONSTRAINT "StockLevelRule_propertyId_locationId_fkey" FOREIGN KEY ("propertyId", "locationId") REFERENCES "StockLocation"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockBatch" ADD CONSTRAINT "StockBatch_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockBatch" ADD CONSTRAINT "StockBatch_organizationId_stockItemId_fkey" FOREIGN KEY ("organizationId", "stockItemId") REFERENCES "StockItem"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockBatch" ADD CONSTRAINT "StockBatch_propertyId_locationId_fkey" FOREIGN KEY ("propertyId", "locationId") REFERENCES "StockLocation"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_organizationId_stockItemId_fkey" FOREIGN KEY ("organizationId", "stockItemId") REFERENCES "StockItem"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_propertyId_locationId_fkey" FOREIGN KEY ("propertyId", "locationId") REFERENCES "StockLocation"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_propertyId_batchId_fkey" FOREIGN KEY ("propertyId", "batchId") REFERENCES "StockBatch"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_propertyId_mealServiceId_fkey" FOREIGN KEY ("propertyId", "mealServiceId") REFERENCES "MealService"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_propertyId_kitchenOrderId_fkey" FOREIGN KEY ("propertyId", "kitchenOrderId") REFERENCES "KitchenOrder"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_propertyId_goodsReceiptLineId_fkey" FOREIGN KEY ("propertyId", "goodsReceiptLineId") REFERENCES "GoodsReceiptLine"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_propertyId_workOrderId_fkey" FOREIGN KEY ("propertyId", "workOrderId") REFERENCES "WorkOrder"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCount" ADD CONSTRAINT "StockCount_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCount" ADD CONSTRAINT "StockCount_propertyId_locationId_fkey" FOREIGN KEY ("propertyId", "locationId") REFERENCES "StockLocation"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCountLine" ADD CONSTRAINT "StockCountLine_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCountLine" ADD CONSTRAINT "StockCountLine_propertyId_countId_fkey" FOREIGN KEY ("propertyId", "countId") REFERENCES "StockCount"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCountLine" ADD CONSTRAINT "StockCountLine_organizationId_stockItemId_fkey" FOREIGN KEY ("organizationId", "stockItemId") REFERENCES "StockItem"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_organizationId_vendorId_fkey" FOREIGN KEY ("organizationId", "vendorId") REFERENCES "Vendor"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_propertyId_purchaseOrderId_fkey" FOREIGN KEY ("propertyId", "purchaseOrderId") REFERENCES "PurchaseOrder"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_organizationId_stockItemId_fkey" FOREIGN KEY ("organizationId", "stockItemId") REFERENCES "StockItem"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsReceipt" ADD CONSTRAINT "GoodsReceipt_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsReceipt" ADD CONSTRAINT "GoodsReceipt_propertyId_purchaseOrderId_fkey" FOREIGN KEY ("propertyId", "purchaseOrderId") REFERENCES "PurchaseOrder"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsReceipt" ADD CONSTRAINT "GoodsReceipt_organizationId_vendorId_fkey" FOREIGN KEY ("organizationId", "vendorId") REFERENCES "Vendor"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsReceipt" ADD CONSTRAINT "GoodsReceipt_propertyId_locationId_fkey" FOREIGN KEY ("propertyId", "locationId") REFERENCES "StockLocation"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsReceipt" ADD CONSTRAINT "GoodsReceipt_organizationId_expenseId_fkey" FOREIGN KEY ("organizationId", "expenseId") REFERENCES "Expense"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsReceiptLine" ADD CONSTRAINT "GoodsReceiptLine_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsReceiptLine" ADD CONSTRAINT "GoodsReceiptLine_propertyId_goodsReceiptId_fkey" FOREIGN KEY ("propertyId", "goodsReceiptId") REFERENCES "GoodsReceipt"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsReceiptLine" ADD CONSTRAINT "GoodsReceiptLine_organizationId_stockItemId_fkey" FOREIGN KEY ("organizationId", "stockItemId") REFERENCES "StockItem"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recipe" ADD CONSTRAINT "Recipe_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recipe" ADD CONSTRAINT "Recipe_propertyId_menuItemId_fkey" FOREIGN KEY ("propertyId", "menuItemId") REFERENCES "MenuItem"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeLine" ADD CONSTRAINT "RecipeLine_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeLine" ADD CONSTRAINT "RecipeLine_propertyId_recipeId_fkey" FOREIGN KEY ("propertyId", "recipeId") REFERENCES "Recipe"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeLine" ADD CONSTRAINT "RecipeLine_organizationId_stockItemId_fkey" FOREIGN KEY ("organizationId", "stockItemId") REFERENCES "StockItem"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedMenu" ADD CONSTRAINT "FixedMenu_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MealService" ADD CONSTRAINT "MealService_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MealService" ADD CONSTRAINT "MealService_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenOrder" ADD CONSTRAINT "KitchenOrder_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenOrder" ADD CONSTRAINT "KitchenOrder_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenOrderItem" ADD CONSTRAINT "KitchenOrderItem_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenOrderItem" ADD CONSTRAINT "KitchenOrderItem_propertyId_orderId_fkey" FOREIGN KEY ("propertyId", "orderId") REFERENCES "KitchenOrder"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenOrderItem" ADD CONSTRAINT "KitchenOrderItem_propertyId_menuItemId_fkey" FOREIGN KEY ("propertyId", "menuItemId") REFERENCES "MenuItem"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenOrderItem" ADD CONSTRAINT "KitchenOrderItem_propertyId_recipeId_fkey" FOREIGN KEY ("propertyId", "recipeId") REFERENCES "Recipe"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerAccount" ADD CONSTRAINT "LedgerAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerAccount" ADD CONSTRAINT "LedgerAccount_organizationId_legalEntityId_fkey" FOREIGN KEY ("organizationId", "legalEntityId") REFERENCES "LegalEntity"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerAccount" ADD CONSTRAINT "LedgerAccount_organizationId_parentId_fkey" FOREIGN KEY ("organizationId", "parentId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerAccount" ADD CONSTRAINT "LedgerAccount_organizationId_custodianMembershipId_fkey" FOREIGN KEY ("organizationId", "custodianMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerAccount" ADD CONSTRAINT "LedgerAccount_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_organizationId_legalEntityId_fkey" FOREIGN KEY ("organizationId", "legalEntityId") REFERENCES "LegalEntity"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_organizationId_reversesId_fkey" FOREIGN KEY ("organizationId", "reversesId") REFERENCES "JournalEntry"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_organizationId_journalEntryId_fkey" FOREIGN KEY ("organizationId", "journalEntryId") REFERENCES "JournalEntry"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_organizationId_accountId_fkey" FOREIGN KEY ("organizationId", "accountId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_organizationId_vendorId_fkey" FOREIGN KEY ("organizationId", "vendorId") REFERENCES "Vendor"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FiscalPeriod" ADD CONSTRAINT "FiscalPeriod_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FiscalPeriod" ADD CONSTRAINT "FiscalPeriod_organizationId_legalEntityId_fkey" FOREIGN KEY ("organizationId", "legalEntityId") REFERENCES "LegalEntity"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FiscalPeriod" ADD CONSTRAINT "FiscalPeriod_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AllocationRule" ADD CONSTRAINT "AllocationRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AllocationRule" ADD CONSTRAINT "AllocationRule_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_organizationId_legalEntityId_fkey" FOREIGN KEY ("organizationId", "legalEntityId") REFERENCES "LegalEntity"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_organizationId_vendorId_fkey" FOREIGN KEY ("organizationId", "vendorId") REFERENCES "Vendor"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_organizationId_categoryAccountId_fkey" FOREIGN KEY ("organizationId", "categoryAccountId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_organizationId_fundingAccountId_fkey" FOREIGN KEY ("organizationId", "fundingAccountId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_organizationId_spentByMembershipId_fkey" FOREIGN KEY ("organizationId", "spentByMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_organizationId_occurrenceId_fkey" FOREIGN KEY ("organizationId", "occurrenceId") REFERENCES "RecurringOccurrence"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_organizationId_allocationRuleId_fkey" FOREIGN KEY ("organizationId", "allocationRuleId") REFERENCES "AllocationRule"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_organizationId_journalEntryId_fkey" FOREIGN KEY ("organizationId", "journalEntryId") REFERENCES "JournalEntry"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseAllocation" ADD CONSTRAINT "ExpenseAllocation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseAllocation" ADD CONSTRAINT "ExpenseAllocation_organizationId_expenseId_fkey" FOREIGN KEY ("organizationId", "expenseId") REFERENCES "Expense"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseAllocation" ADD CONSTRAINT "ExpenseAllocation_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpenseTemplate" ADD CONSTRAINT "RecurringExpenseTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpenseTemplate" ADD CONSTRAINT "RecurringExpenseTemplate_organizationId_vendorId_fkey" FOREIGN KEY ("organizationId", "vendorId") REFERENCES "Vendor"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpenseTemplate" ADD CONSTRAINT "RecurringExpenseTemplate_organizationId_categoryAccountId_fkey" FOREIGN KEY ("organizationId", "categoryAccountId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpenseTemplate" ADD CONSTRAINT "RecurringExpenseTemplate_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringOccurrence" ADD CONSTRAINT "RecurringOccurrence_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringOccurrence" ADD CONSTRAINT "RecurringOccurrence_organizationId_templateId_fkey" FOREIGN KEY ("organizationId", "templateId") REFERENCES "RecurringExpenseTemplate"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringOccurrence" ADD CONSTRAINT "RecurringOccurrence_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Disbursement" ADD CONSTRAINT "Disbursement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Disbursement" ADD CONSTRAINT "Disbursement_organizationId_legalEntityId_fkey" FOREIGN KEY ("organizationId", "legalEntityId") REFERENCES "LegalEntity"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Disbursement" ADD CONSTRAINT "Disbursement_organizationId_fromAccountId_fkey" FOREIGN KEY ("organizationId", "fromAccountId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Disbursement" ADD CONSTRAINT "Disbursement_organizationId_expenseId_fkey" FOREIGN KEY ("organizationId", "expenseId") REFERENCES "Expense"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Disbursement" ADD CONSTRAINT "Disbursement_organizationId_vendorId_fkey" FOREIGN KEY ("organizationId", "vendorId") REFERENCES "Vendor"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Disbursement" ADD CONSTRAINT "Disbursement_organizationId_payeeMembershipId_fkey" FOREIGN KEY ("organizationId", "payeeMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Disbursement" ADD CONSTRAINT "Disbursement_organizationId_journalEntryId_fkey" FOREIGN KEY ("organizationId", "journalEntryId") REFERENCES "JournalEntry"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Disbursement" ADD CONSTRAINT "Disbursement_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashHandover" ADD CONSTRAINT "CashHandover_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashHandover" ADD CONSTRAINT "CashHandover_organizationId_fromAccountId_fkey" FOREIGN KEY ("organizationId", "fromAccountId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashHandover" ADD CONSTRAINT "CashHandover_organizationId_toAccountId_fkey" FOREIGN KEY ("organizationId", "toAccountId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashHandover" ADD CONSTRAINT "CashHandover_organizationId_initiatedByMembershipId_fkey" FOREIGN KEY ("organizationId", "initiatedByMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashHandover" ADD CONSTRAINT "CashHandover_organizationId_acknowledgedByMembershipId_fkey" FOREIGN KEY ("organizationId", "acknowledgedByMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashHandover" ADD CONSTRAINT "CashHandover_organizationId_journalEntryId_fkey" FOREIGN KEY ("organizationId", "journalEntryId") REFERENCES "JournalEntry"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashHandover" ADD CONSTRAINT "CashHandover_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_organizationId_legalEntityId_fkey" FOREIGN KEY ("organizationId", "legalEntityId") REFERENCES "LegalEntity"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_organizationId_fromAccountId_fkey" FOREIGN KEY ("organizationId", "fromAccountId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_organizationId_toAccountId_fkey" FOREIGN KEY ("organizationId", "toAccountId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_organizationId_journalEntryId_fkey" FOREIGN KEY ("organizationId", "journalEntryId") REFERENCES "JournalEntry"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementImport" ADD CONSTRAINT "BankStatementImport_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementImport" ADD CONSTRAINT "BankStatementImport_organizationId_accountId_fkey" FOREIGN KEY ("organizationId", "accountId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementImport" ADD CONSTRAINT "BankStatementImport_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementLine" ADD CONSTRAINT "BankStatementLine_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementLine" ADD CONSTRAINT "BankStatementLine_organizationId_importId_fkey" FOREIGN KEY ("organizationId", "importId") REFERENCES "BankStatementImport"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementLine" ADD CONSTRAINT "BankStatementLine_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationMatch" ADD CONSTRAINT "ReconciliationMatch_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationMatch" ADD CONSTRAINT "ReconciliationMatch_organizationId_statementLineId_fkey" FOREIGN KEY ("organizationId", "statementLineId") REFERENCES "BankStatementLine"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationMatch" ADD CONSTRAINT "ReconciliationMatch_organizationId_journalLineId_fkey" FOREIGN KEY ("organizationId", "journalLineId") REFERENCES "JournalLine"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationMatch" ADD CONSTRAINT "ReconciliationMatch_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffProfile" ADD CONSTRAINT "StaffProfile_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffProfile" ADD CONSTRAINT "StaffProfile_organizationId_membershipId_fkey" FOREIGN KEY ("organizationId", "membershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffProfile" ADD CONSTRAINT "StaffProfile_organizationId_legalEntityId_fkey" FOREIGN KEY ("organizationId", "legalEntityId") REFERENCES "LegalEntity"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffProfile" ADD CONSTRAINT "StaffProfile_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_organizationId_membershipId_fkey" FOREIGN KEY ("organizationId", "membershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnsiteChallenge" ADD CONSTRAINT "OnsiteChallenge_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceEvent" ADD CONSTRAINT "AttendanceEvent_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceEvent" ADD CONSTRAINT "AttendanceEvent_organizationId_membershipId_fkey" FOREIGN KEY ("organizationId", "membershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceEvent" ADD CONSTRAINT "AttendanceEvent_propertyId_shiftId_fkey" FOREIGN KEY ("propertyId", "shiftId") REFERENCES "Shift"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceEvent" ADD CONSTRAINT "AttendanceEvent_propertyId_challengeId_fkey" FOREIGN KEY ("propertyId", "challengeId") REFERENCES "OnsiteChallenge"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffRequest" ADD CONSTRAINT "StaffRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffRequest" ADD CONSTRAINT "StaffRequest_organizationId_membershipId_fkey" FOREIGN KEY ("organizationId", "membershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffRequest" ADD CONSTRAINT "StaffRequest_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollPeriod" ADD CONSTRAINT "PayrollPeriod_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollPeriod" ADD CONSTRAINT "PayrollPeriod_organizationId_legalEntityId_fkey" FOREIGN KEY ("organizationId", "legalEntityId") REFERENCES "LegalEntity"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollPeriod" ADD CONSTRAINT "PayrollPeriod_organizationId_journalEntryId_fkey" FOREIGN KEY ("organizationId", "journalEntryId") REFERENCES "JournalEntry"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollPeriod" ADD CONSTRAINT "PayrollPeriod_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollLine" ADD CONSTRAINT "PayrollLine_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollLine" ADD CONSTRAINT "PayrollLine_organizationId_periodId_fkey" FOREIGN KEY ("organizationId", "periodId") REFERENCES "PayrollPeriod"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollLine" ADD CONSTRAINT "PayrollLine_organizationId_membershipId_fkey" FOREIGN KEY ("organizationId", "membershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollLine" ADD CONSTRAINT "PayrollLine_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewInvite" ADD CONSTRAINT "ReviewInvite_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewInvite" ADD CONSTRAINT "ReviewInvite_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_propertyId_improvementTaskId_fkey" FOREIGN KEY ("propertyId", "improvementTaskId") REFERENCES "Task"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportTarget" ADD CONSTRAINT "ExportTarget_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportTarget" ADD CONSTRAINT "ExportTarget_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportRun" ADD CONSTRAINT "ExportRun_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportRun" ADD CONSTRAINT "ExportRun_organizationId_targetId_fkey" FOREIGN KEY ("organizationId", "targetId") REFERENCES "ExportTarget"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportRun" ADD CONSTRAINT "ExportRun_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportRecord" ADD CONSTRAINT "ExportRecord_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportRecord" ADD CONSTRAINT "ExportRecord_organizationId_targetId_fkey" FOREIGN KEY ("organizationId", "targetId") REFERENCES "ExportTarget"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportRecord" ADD CONSTRAINT "ExportRecord_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
