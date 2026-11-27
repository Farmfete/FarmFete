-- Dynamic pricing: rate plans become channel plans (Direct / OTA / Corporate), unit rates,
-- seasons, stay rules and dated overrides replace SeasonRate / DailyRate. The old rate plans
-- (unit × meal plan) have no faithful mapping to channel plans, and no production data exists,
-- so this migration refuses to run over existing rate plans instead of guessing.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "RatePlan") OR EXISTS (SELECT 1 FROM "PricingRule") OR EXISTS (SELECT 1 FROM "Season") THEN
    RAISE EXCEPTION 'Development data found. This migration restructures pricing: run `npm run db:reset` (drops, migrates, re-seeds).';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "SalesChannel" AS ENUM ('DIRECT', 'OTA', 'CORPORATE');

-- CreateEnum
CREATE TYPE "SeasonKind" AS ENUM ('PEAK', 'OFF_SEASON', 'LONG_WEEKEND', 'FESTIVAL', 'SPECIAL');

-- CreateEnum
CREATE TYPE "AdjustType" AS ENUM ('PERCENT', 'AMOUNT', 'FIXED');

-- AlterEnum
ALTER TYPE "QuoteLineKind" ADD VALUE 'PET';

-- AlterEnum
BEGIN;
CREATE TYPE "PricingRuleKind_new" AS ENUM ('OCCUPANCY', 'LAST_MINUTE', 'EARLY_BIRD', 'LENGTH_OF_STAY', 'REPEAT_GUEST');
ALTER TABLE "PricingRule" ALTER COLUMN "kind" TYPE "PricingRuleKind_new" USING ("kind"::text::"PricingRuleKind_new");
ALTER TYPE "PricingRuleKind" RENAME TO "PricingRuleKind_old";
ALTER TYPE "PricingRuleKind_new" RENAME TO "PricingRuleKind";
DROP TYPE "PricingRuleKind_old";
COMMIT;

-- DropForeignKey
ALTER TABLE "RatePlan" DROP CONSTRAINT "RatePlan_propertyId_unitId_fkey";

-- DropForeignKey
ALTER TABLE "RatePlan" DROP CONSTRAINT "RatePlan_propertyId_mealPlanId_fkey";

-- DropForeignKey
ALTER TABLE "SeasonRate" DROP CONSTRAINT "SeasonRate_organizationId_propertyId_fkey";

-- DropForeignKey
ALTER TABLE "SeasonRate" DROP CONSTRAINT "SeasonRate_propertyId_seasonId_fkey";

-- DropForeignKey
ALTER TABLE "SeasonRate" DROP CONSTRAINT "SeasonRate_propertyId_ratePlanId_fkey";

-- DropForeignKey
ALTER TABLE "DailyRate" DROP CONSTRAINT "DailyRate_organizationId_propertyId_fkey";

-- DropForeignKey
ALTER TABLE "DailyRate" DROP CONSTRAINT "DailyRate_propertyId_ratePlanId_fkey";

-- DropForeignKey
ALTER TABLE "PricingRule" DROP CONSTRAINT "PricingRule_propertyId_ratePlanId_fkey";

-- DropIndex
DROP INDEX "Season_propertyId_id_key";

-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "managerDiscountCapBp" INTEGER NOT NULL DEFAULT 1000;

-- AlterTable
ALTER TABLE "RatePlan" DROP COLUMN "discountBp",
DROP COLUMN "mealPlanId",
DROP COLUMN "minNights",
DROP COLUMN "unitId",
DROP COLUMN "validFrom",
DROP COLUMN "validTo",
ADD COLUMN     "adjustBp" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "channel" "SalesChannel" NOT NULL,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Season" ADD COLUMN     "adjustType" "AdjustType" NOT NULL,
ADD COLUMN     "adjustValue" INTEGER NOT NULL,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "kind" "SeasonKind" NOT NULL,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'manual',
ADD COLUMN     "unitId" UUID;

-- AlterTable
ALTER TABLE "PricingRule" DROP COLUMN "ceilingPaise",
DROP COLUMN "dateFrom",
DROP COLUMN "dateTo",
DROP COLUMN "floorPaise",
DROP COLUMN "params",
DROP COLUMN "priority",
DROP COLUMN "ratePlanId",
ADD COLUMN     "channel" "SalesChannel",
ADD COLUMN     "days" INTEGER,
ADD COLUMN     "minNights" INTEGER,
ADD COLUMN     "thresholdBp" INTEGER,
ALTER COLUMN "minAllowedBp" SET DEFAULT -5000,
ALTER COLUMN "maxAllowedBp" SET DEFAULT 5000;

-- AlterTable
ALTER TABLE "Coupon" ADD COLUMN     "channels" "SalesChannel"[],
ADD COLUMN     "description" TEXT,
ADD COLUMN     "minNights" INTEGER;

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "channel" "SalesChannel" NOT NULL DEFAULT 'DIRECT',
ADD COLUMN     "overrideReason" TEXT;

-- AlterTable
ALTER TABLE "BookingUnit" ADD COLUMN     "mealPlanId" UUID;

-- DropTable
DROP TABLE "SeasonRate";

-- DropTable
DROP TABLE "DailyRate";

-- CreateTable
CREATE TABLE "UnitRate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "kind" "BookingKind" NOT NULL,
    "basePaise" INTEGER NOT NULL,
    "friPaise" INTEGER,
    "satPaise" INTEGER,
    "sunPaise" INTEGER,
    "extraAdultPaise" INTEGER NOT NULL DEFAULT 0,
    "extraChildPaise" INTEGER NOT NULL DEFAULT 0,
    "petPaise" INTEGER NOT NULL DEFAULT 0,
    "floorPaise" INTEGER,
    "ceilingPaise" INTEGER,
    "sourceDocument" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UnitRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateOverride" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "ratePaise" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdByMembershipId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StayRule" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "unitId" UUID,
    "startDate" DATE,
    "endDate" DATE,
    "weekdays" INTEGER[],
    "minNights" INTEGER,
    "closedToArrival" BOOLEAN NOT NULL DEFAULT false,
    "closedToDeparture" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdByMembershipId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StayRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UnitRate_propertyId_idx" ON "UnitRate"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "UnitRate_unitId_kind_key" ON "UnitRate"("unitId", "kind");

-- CreateIndex
CREATE INDEX "RateOverride_propertyId_idx" ON "RateOverride"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "RateOverride_unitId_date_key" ON "RateOverride"("unitId", "date");

-- CreateIndex
CREATE INDEX "StayRule_propertyId_idx" ON "StayRule"("propertyId");

-- CreateIndex
CREATE INDEX "Season_propertyId_idx" ON "Season"("propertyId");

-- AddForeignKey
ALTER TABLE "UnitRate" ADD CONSTRAINT "UnitRate_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitRate" ADD CONSTRAINT "UnitRate_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RateOverride" ADD CONSTRAINT "RateOverride_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RateOverride" ADD CONSTRAINT "RateOverride_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Season" ADD CONSTRAINT "Season_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StayRule" ADD CONSTRAINT "StayRule_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StayRule" ADD CONSTRAINT "StayRule_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingUnit" ADD CONSTRAINT "BookingUnit_propertyId_mealPlanId_fkey" FOREIGN KEY ("propertyId", "mealPlanId") REFERENCES "MealPlanDef"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
