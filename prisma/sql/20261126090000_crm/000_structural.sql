-- AlterEnum
ALTER TYPE "TaskKind" ADD VALUE 'FOLLOW_UP';

-- AlterTable
ALTER TABLE "PricingRule" ADD COLUMN     "minStays" INTEGER;

-- AlterTable
ALTER TABLE "Enquiry" ADD COLUMN     "abandonedBookingId" UUID,
ADD COLUMN     "createdByMembershipId" UUID,
ADD COLUMN     "firstResponseAt" TIMESTAMP(3),
ADD COLUMN     "flexibleDates" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "followUpAlertedAt" TIMESTAMP(3),
ADD COLUMN     "lostAt" TIMESTAMP(3),
ADD COLUMN     "occasion" TEXT,
ADD COLUMN     "queryType" TEXT,
ADD COLUMN     "quotedAt" TIMESTAMP(3),
ADD COLUMN     "sourceDetail" TEXT,
ADD COLUMN     "visitorId" TEXT,
ADD COLUMN     "wonAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "enquiryId" UUID;

-- CreateIndex
CREATE INDEX "Enquiry_organizationId_phoneE164_idx" ON "Enquiry"("organizationId", "phoneE164");

-- CreateIndex
CREATE UNIQUE INDEX "Enquiry_organizationId_abandonedBookingId_key" ON "Enquiry"("organizationId", "abandonedBookingId");
