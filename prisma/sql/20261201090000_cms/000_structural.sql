-- CreateEnum
CREATE TYPE "SectionKind" AS ENUM ('TEXT', 'IMAGE', 'GALLERY', 'IMAGE_TEXT', 'CTA');

-- DropIndex
DROP INDEX "ContentItem_propertyId_idx";

-- AlterTable
ALTER TABLE "Unit" ADD COLUMN     "bhkLabel" TEXT,
ADD COLUMN     "headline" TEXT,
ADD COLUMN     "priceLabel" TEXT,
ADD COLUMN     "rooms" JSONB;

-- AlterTable
ALTER TABLE "ContentItem" ADD COLUMN     "galleryIds" UUID[],
ADD COLUMN     "longBody" TEXT,
ADD COLUMN     "slug" TEXT;

-- AlterTable
ALTER TABLE "SiteSettings" ADD COLUMN     "heroOverlay" INTEGER NOT NULL DEFAULT 35,
ADD COLUMN     "labels" JSONB,
ADD COLUMN     "logoDarkMediaId" UUID,
ADD COLUMN     "logoMediaId" UUID,
ADD COLUMN     "symbolMediaId" UUID,
ADD COLUMN     "theme" JSONB;

-- CreateTable
CREATE TABLE "RoomReport" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "status" "Readiness" NOT NULL,
    "note" TEXT,
    "mediaIds" UUID[],
    "reportedByMembershipId" UUID NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "resolvedByMembershipId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoomReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PageSection" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "pageSlug" TEXT NOT NULL,
    "kind" "SectionKind" NOT NULL,
    "heading" TEXT,
    "body" TEXT,
    "mediaIds" UUID[],
    "ctaLabel" TEXT,
    "ctaHref" TEXT,
    "imageSide" TEXT NOT NULL DEFAULT 'left',
    "tone" TEXT NOT NULL DEFAULT 'light',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PageSection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RoomReport_propertyId_unitId_createdAt_idx" ON "RoomReport"("propertyId", "unitId", "createdAt");

-- CreateIndex
CREATE INDEX "PageSection_propertyId_pageSlug_sortOrder_idx" ON "PageSection"("propertyId", "pageSlug", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "ContentItem_propertyId_collection_slug_key" ON "ContentItem"("propertyId", "collection", "slug");

-- AddForeignKey
ALTER TABLE "RoomReport" ADD CONSTRAINT "RoomReport_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomReport" ADD CONSTRAINT "RoomReport_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomReport" ADD CONSTRAINT "RoomReport_organizationId_reportedByMembershipId_fkey" FOREIGN KEY ("organizationId", "reportedByMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomReport" ADD CONSTRAINT "RoomReport_organizationId_resolvedByMembershipId_fkey" FOREIGN KEY ("organizationId", "resolvedByMembershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PageSection" ADD CONSTRAINT "PageSection_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteSettings" ADD CONSTRAINT "SiteSettings_propertyId_logoMediaId_fkey" FOREIGN KEY ("propertyId", "logoMediaId") REFERENCES "MediaAsset"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteSettings" ADD CONSTRAINT "SiteSettings_propertyId_logoDarkMediaId_fkey" FOREIGN KEY ("propertyId", "logoDarkMediaId") REFERENCES "MediaAsset"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteSettings" ADD CONSTRAINT "SiteSettings_propertyId_symbolMediaId_fkey" FOREIGN KEY ("propertyId", "symbolMediaId") REFERENCES "MediaAsset"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
