-- CreateEnum
CREATE TYPE "ReviewSource" AS ENUM ('DIRECT', 'GOOGLE', 'AIRBNB', 'BOOKING_COM', 'MAKEMYTRIP', 'OTHER');

-- AlterTable
ALTER TABLE "GuestInfo" ADD COLUMN     "airbnbReviewUrl" TEXT,
ADD COLUMN     "bookingComReviewUrl" TEXT,
ADD COLUMN     "googleReviewUrl" TEXT,
ADD COLUMN     "reviewExternalPrompt" TEXT NOT NULL DEFAULT 'everyone',
ADD COLUMN     "reviewHighScore" INTEGER NOT NULL DEFAULT 4,
ADD COLUMN     "reviewLowScore" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "reviewRequestDelayDays" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Review" ADD COLUMN     "categoryRatings" JSONB,
ADD COLUMN     "createdByMembershipId" UUID,
ADD COLUMN     "externalId" TEXT,
ADD COLUMN     "externalUrl" TEXT,
ADD COLUMN     "importBatchId" UUID,
ADD COLUMN     "issueTags" TEXT[],
ADD COLUMN     "lowScoreAlertedAt" TIMESTAMP(3),
ADD COLUMN     "mediaIds" TEXT[],
ADD COLUMN     "nps" INTEGER,
ADD COLUMN     "respondedAt" TIMESTAMP(3),
ADD COLUMN     "respondedByMembershipId" UUID,
ADD COLUMN     "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "source" "ReviewSource" NOT NULL DEFAULT 'DIRECT',
ADD COLUMN     "unitId" UUID;

-- CreateTable
CREATE TABLE "ReviewNote" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "reviewId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "authorMembershipId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReviewNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewStaff" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "reviewId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReviewStaff_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReviewNote_propertyId_idx" ON "ReviewNote"("propertyId");

-- CreateIndex
CREATE INDEX "ReviewStaff_propertyId_idx" ON "ReviewStaff"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewStaff_reviewId_membershipId_key" ON "ReviewStaff"("reviewId", "membershipId");

-- CreateIndex
CREATE INDEX "Review_propertyId_reviewedAt_idx" ON "Review"("propertyId", "reviewedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Review_propertyId_id_key" ON "Review"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Review_organizationId_source_externalId_key" ON "Review"("organizationId", "source", "externalId");

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewNote" ADD CONSTRAINT "ReviewNote_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewNote" ADD CONSTRAINT "ReviewNote_propertyId_reviewId_fkey" FOREIGN KEY ("propertyId", "reviewId") REFERENCES "Review"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewNote" ADD CONSTRAINT "ReviewNote_organizationId_authorMembershipId_fkey" FOREIGN KEY ("organizationId", "authorMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewStaff" ADD CONSTRAINT "ReviewStaff_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewStaff" ADD CONSTRAINT "ReviewStaff_propertyId_reviewId_fkey" FOREIGN KEY ("propertyId", "reviewId") REFERENCES "Review"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewStaff" ADD CONSTRAINT "ReviewStaff_organizationId_membershipId_fkey" FOREIGN KEY ("organizationId", "membershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
