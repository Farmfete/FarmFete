-- CreateEnum
CREATE TYPE "IncidentKind" AS ENUM ('DAMAGE', 'NOISE_RULES', 'POWER', 'WATER', 'MEDICAL', 'SAFETY', 'GUEST_COMPLAINT', 'LOST_FOUND', 'OTHER');

-- AlterEnum
ALTER TYPE "MealType" ADD VALUE 'BBQ';

-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "mealTimes" JSONB NOT NULL DEFAULT '{"BREAKFAST":"08:30","LUNCH":"13:30","SNACKS":"17:00","DINNER":"20:30","BBQ":"19:30"}';

-- AlterTable
ALTER TABLE "AddOn" ADD COLUMN     "mealType" "MealType";

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "checkInDetails" JSONB,
ADD COLUMN     "checkOutDetails" JSONB;

-- AlterTable
ALTER TABLE "MealService" ADD COLUMN     "menuPackage" TEXT,
ADD COLUMN     "servingTime" TEXT;

-- CreateTable
CREATE TABLE "Incident" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "kind" "IncidentKind" NOT NULL,
    "severity" "Priority" NOT NULL DEFAULT 'NORMAL',
    "bookingId" UUID,
    "unitId" UUID,
    "description" TEXT NOT NULL,
    "mediaIds" TEXT[],
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reportedByMembershipId" UUID NOT NULL,
    "folioLineId" UUID,
    "resolution" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedByMembershipId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Incident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashCount" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "countDate" DATE NOT NULL,
    "denominations" JSONB NOT NULL,
    "countedPaise" INTEGER NOT NULL,
    "expectedPaise" INTEGER NOT NULL,
    "variancePaise" INTEGER NOT NULL,
    "note" TEXT,
    "countedByMembershipId" UUID NOT NULL,
    "reviewedByMembershipId" UUID,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CashCount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sop" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "titleEn" TEXT NOT NULL,
    "titleHi" TEXT NOT NULL,
    "stepsEn" TEXT NOT NULL,
    "stepsHi" TEXT NOT NULL,
    "callWho" JSONB NOT NULL,
    "actions" TEXT[],
    "roles" "BaseRole"[],
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedByMembershipId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Sop_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Incident_propertyId_occurredAt_idx" ON "Incident"("propertyId", "occurredAt");

-- CreateIndex
CREATE INDEX "CashCount_propertyId_idx" ON "CashCount"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "CashCount_accountId_countDate_key" ON "CashCount"("accountId", "countDate");

-- CreateIndex
CREATE UNIQUE INDEX "Sop_propertyId_key_key" ON "Sop"("propertyId", "key");

-- AddForeignKey
ALTER TABLE "Incident" ADD CONSTRAINT "Incident_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Incident" ADD CONSTRAINT "Incident_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Incident" ADD CONSTRAINT "Incident_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Incident" ADD CONSTRAINT "Incident_organizationId_reportedByMembershipId_fkey" FOREIGN KEY ("organizationId", "reportedByMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashCount" ADD CONSTRAINT "CashCount_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashCount" ADD CONSTRAINT "CashCount_organizationId_accountId_fkey" FOREIGN KEY ("organizationId", "accountId") REFERENCES "LedgerAccount"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashCount" ADD CONSTRAINT "CashCount_organizationId_countedByMembershipId_fkey" FOREIGN KEY ("organizationId", "countedByMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sop" ADD CONSTRAINT "Sop_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
