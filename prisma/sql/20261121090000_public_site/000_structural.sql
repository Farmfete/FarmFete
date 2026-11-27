-- CreateEnum
CREATE TYPE "ContentCollection" AS ENUM ('HIGHLIGHT', 'EXPERIENCE', 'EVENT_TYPE', 'INSTAGRAM');

-- AlterTable
ALTER TABLE "MediaAsset" ADD COLUMN     "area" TEXT,
ADD COLUMN     "caption" TEXT,
ADD COLUMN     "season" TEXT,
ADD COLUMN     "showInGallery" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Faq" ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'General',
ADD COLUMN     "isFeatured" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Enquiry" ADD COLUMN     "checkIn" DATE,
ADD COLUMN     "checkOut" DATE,
ADD COLUMN     "eventType" TEXT;

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "attribution" JSONB;

-- CreateTable
CREATE TABLE "ContentItem" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "collection" "ContentCollection" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "mediaId" UUID,
    "addOnId" UUID,
    "linkUrl" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteSettings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "tagline" TEXT,
    "whatsappE164" TEXT,
    "whatsappMessage" TEXT NOT NULL DEFAULT 'Hi FarmFete, I''d like to know more about staying with you.',
    "instagramHandle" TEXT,
    "ga4MeasurementId" TEXT,
    "metaPixelId" TEXT,
    "heroMediaId" UUID,
    "heroVideoUrl" TEXT,
    "nearestCity" TEXT,
    "distanceKm" INTEGER,
    "driveTime" TEXT,
    "exitOfferEnabled" BOOLEAN NOT NULL DEFAULT false,
    "exitOfferTitle" TEXT,
    "exitOfferBody" TEXT,
    "exitOfferPromoCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContentItem_propertyId_idx" ON "ContentItem"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "SiteSettings_propertyId_key" ON "SiteSettings"("propertyId");

-- AddForeignKey
ALTER TABLE "ContentItem" ADD CONSTRAINT "ContentItem_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentItem" ADD CONSTRAINT "ContentItem_propertyId_mediaId_fkey" FOREIGN KEY ("propertyId", "mediaId") REFERENCES "MediaAsset"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentItem" ADD CONSTRAINT "ContentItem_propertyId_addOnId_fkey" FOREIGN KEY ("propertyId", "addOnId") REFERENCES "AddOn"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteSettings" ADD CONSTRAINT "SiteSettings_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteSettings" ADD CONSTRAINT "SiteSettings_propertyId_heroMediaId_fkey" FOREIGN KEY ("propertyId", "heroMediaId") REFERENCES "MediaAsset"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
