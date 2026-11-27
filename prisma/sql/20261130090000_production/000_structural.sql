-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "importBatchId" UUID,
ADD COLUMN     "importedHistory" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "originalRef" TEXT;

-- CreateTable
CREATE TABLE "RateLimitBucket" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hits" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RateLimitBucket_key_key" ON "RateLimitBucket"("key");

-- CreateIndex
CREATE INDEX "RateLimitBucket_windowStart_idx" ON "RateLimitBucket"("windowStart");

-- CreateIndex
CREATE INDEX "Enquiry_organizationId_createdAt_idx" ON "Enquiry"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "Booking_propertyId_checkInDate_idx" ON "Booking"("propertyId", "checkInDate");

-- CreateIndex
CREATE INDEX "Booking_propertyId_checkOutDate_idx" ON "Booking"("propertyId", "checkOutDate");

-- CreateIndex
CREATE INDEX "Receipt_organizationId_status_receivedAt_idx" ON "Receipt"("organizationId", "status", "receivedAt");

-- CreateIndex
CREATE INDEX "Notification_organizationId_createdAt_idx" ON "Notification"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "JournalEntry_organizationId_effectiveDate_idx" ON "JournalEntry"("organizationId", "effectiveDate");

-- CreateIndex
CREATE INDEX "JournalLine_organizationId_unitId_idx" ON "JournalLine"("organizationId", "unitId");

-- CreateIndex
CREATE INDEX "Expense_organizationId_incurredAt_idx" ON "Expense"("organizationId", "incurredAt");

-- CreateIndex
CREATE INDEX "Review_propertyId_publishedAt_idx" ON "Review"("propertyId", "publishedAt");
