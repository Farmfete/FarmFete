-- CreateEnum
CREATE TYPE "PaymentPlan" AS ENUM ('FULL', 'ADVANCE');

-- CreateEnum
CREATE TYPE "IntentKind" AS ENUM ('CHECKOUT', 'BALANCE', 'CHANGE');

-- CreateEnum
CREATE TYPE "ChangeRequestKind" AS ENUM ('DATES', 'GUESTS', 'ADDONS', 'CANCEL');

-- CreateEnum
CREATE TYPE "ChangeRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "advancePercentBp" INTEGER NOT NULL DEFAULT 3000,
ADD COLUMN     "balanceLinkDaysBefore" INTEGER NOT NULL DEFAULT 7,
ADD COLUMN     "balanceReminderDays" INTEGER[] DEFAULT ARRAY[3, 1]::INTEGER[],
ADD COLUMN     "preArrivalOpensDays" INTEGER NOT NULL DEFAULT 5;

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "balanceDuePaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "billingAddress" TEXT,
ADD COLUMN     "billingGstin" TEXT,
ADD COLUMN     "billingName" TEXT,
ADD COLUMN     "occasion" TEXT,
ADD COLUMN     "paymentPlan" "PaymentPlan" NOT NULL DEFAULT 'FULL',
ADD COLUMN     "policyAcceptedAt" TIMESTAMP(3),
ADD COLUMN     "preArrivalSubmittedAt" TIMESTAMP(3),
ADD COLUMN     "requiredUpfrontPaise" INTEGER,
ADD COLUMN     "vehicleNumbers" TEXT[];

-- AlterTable
ALTER TABLE "GuestIdDocument" ALTER COLUMN "capturedByMembershipId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "PaymentIntent" ADD COLUMN     "changeRequestId" UUID,
ADD COLUMN     "kind" "IntentKind" NOT NULL DEFAULT 'CHECKOUT',
ADD COLUMN     "paymentLinkId" TEXT,
ADD COLUMN     "providerPaymentId" TEXT,
ADD COLUMN     "shortUrl" TEXT;

-- CreateTable
CREATE TABLE "BookingChangeRequest" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "kind" "ChangeRequestKind" NOT NULL,
    "status" "ChangeRequestStatus" NOT NULL DEFAULT 'PENDING',
    "requested" JSONB NOT NULL,
    "note" TEXT,
    "newQuoteId" UUID,
    "differencePaise" INTEGER,
    "decidedByMembershipId" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "requestedByContactId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BookingChangeRequest_propertyId_bookingId_idx" ON "BookingChangeRequest"("propertyId", "bookingId");

-- CreateIndex
CREATE INDEX "BookingChangeRequest_propertyId_status_idx" ON "BookingChangeRequest"("propertyId", "status");

-- AddForeignKey
ALTER TABLE "BookingChangeRequest" ADD CONSTRAINT "BookingChangeRequest_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingChangeRequest" ADD CONSTRAINT "BookingChangeRequest_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingChangeRequest" ADD CONSTRAINT "BookingChangeRequest_propertyId_newQuoteId_fkey" FOREIGN KEY ("propertyId", "newQuoteId") REFERENCES "Quote"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
