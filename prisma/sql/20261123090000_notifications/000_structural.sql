-- AlterTable
ALTER TABLE "NotificationTemplate" ADD COLUMN     "providerLanguage" TEXT NOT NULL DEFAULT 'en',
ADD COLUMN     "providerParams" TEXT[],
ADD COLUMN     "updatedByMembershipId" UUID;

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "ackRequired" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "acknowledgedAt" TIMESTAMP(3),
ADD COLUMN     "audience" TEXT NOT NULL DEFAULT 'guest',
ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "escalatedAt" TIMESTAMP(3),
ADD COLUMN     "escalationOfId" UUID,
ADD COLUMN     "eventId" UUID,
ADD COLUMN     "failedAt" TIMESTAMP(3),
ADD COLUMN     "fallbackOfId" UUID,
ADD COLUMN     "preview" TEXT,
ADD COLUMN     "provider" TEXT,
ADD COLUMN     "providerMessageId" TEXT,
ADD COLUMN     "readAt" TIMESTAMP(3),
ADD COLUMN     "subject" TEXT,
ADD COLUMN     "templateKey" TEXT,
ADD COLUMN     "templateVersion" INTEGER;

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID,
    "type" TEXT NOT NULL,
    "bookingId" UUID,
    "contactId" UUID,
    "enquiryId" UUID,
    "data" JSONB NOT NULL,
    "dedupeKey" TEXT,
    "processedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushSubscription" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "userAgent" TEXT,
    "lastSuccessAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuestInfo" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "wifiName" TEXT,
    "wifiPassword" TEXT,
    "caretakerMembershipId" UUID,
    "caretakerName" TEXT,
    "caretakerPhone" TEXT,
    "emergencyContacts" TEXT,
    "whatToCarry" TEXT,
    "directions" TEXT,
    "brochureUrl" TEXT,
    "rebookPromoCode" TEXT,
    "emailFrom" TEXT,
    "staffAlertsWhatsappE164" TEXT,
    "alertEscalationMinutes" INTEGER NOT NULL DEFAULT 60,
    "digestHour" INTEGER NOT NULL DEFAULT 8,
    "marketingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuestInfo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutboxEvent_processedAt_createdAt_idx" ON "OutboxEvent"("processedAt", "createdAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_organizationId_propertyId_idx" ON "OutboxEvent"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxEvent_organizationId_dedupeKey_key" ON "OutboxEvent"("organizationId", "dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");

-- CreateIndex
CREATE INDEX "PushSubscription_organizationId_idx" ON "PushSubscription"("organizationId");

-- CreateIndex
CREATE INDEX "PushSubscription_organizationId_propertyId_idx" ON "PushSubscription"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "GuestInfo_propertyId_key" ON "GuestInfo"("propertyId");

-- CreateIndex
CREATE INDEX "Notification_membershipId_createdAt_idx" ON "Notification"("membershipId", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_ackRequired_acknowledgedAt_escalatedAt_idx" ON "Notification"("ackRequired", "acknowledgedAt", "escalatedAt");

-- CreateIndex
CREATE INDEX "Notification_provider_providerMessageId_idx" ON "Notification"("provider", "providerMessageId");

-- AddForeignKey
ALTER TABLE "OutboxEvent" ADD CONSTRAINT "OutboxEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboxEvent" ADD CONSTRAINT "OutboxEvent_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestInfo" ADD CONSTRAINT "GuestInfo_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
