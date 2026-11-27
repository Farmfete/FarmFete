-- Units become a tree (WHOLE_PROPERTY parent of cottages/rooms/lawns) and replace the
-- Product layer. No production data exists yet, so instead of a lossy automatic mapping this
-- migration refuses to run on a database that already holds units or bookings.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Unit") OR EXISTS (SELECT 1 FROM "Booking") THEN
    RAISE EXCEPTION 'Development data found. This migration restructures units: run `npm run db:reset` (drops, migrates, re-seeds).';
  END IF;
END $$;

-- CreateEnum
ALTER TYPE "ProductKind" RENAME TO "BookingKind";

-- CreateEnum
CREATE TYPE "AddOnPriceType" AS ENUM ('PER_BOOKING', 'PER_PERSON', 'PER_NIGHT');

-- CreateEnum
CREATE TYPE "UnitKind" AS ENUM ('WHOLE_PROPERTY', 'COTTAGE', 'ROOM', 'LAWN');

-- DropForeignKey
ALTER TABLE "MediaAsset" DROP CONSTRAINT "MediaAsset_propertyId_productId_fkey";

-- DropForeignKey
ALTER TABLE "ProductAmenity" DROP CONSTRAINT "ProductAmenity_organizationId_propertyId_fkey";

-- DropForeignKey
ALTER TABLE "ProductAmenity" DROP CONSTRAINT "ProductAmenity_propertyId_productId_fkey";

-- DropForeignKey
ALTER TABLE "ProductAmenity" DROP CONSTRAINT "ProductAmenity_propertyId_amenityId_fkey";

-- DropForeignKey
ALTER TABLE "Product" DROP CONSTRAINT "Product_organizationId_propertyId_fkey";

-- DropForeignKey
ALTER TABLE "ProductUnit" DROP CONSTRAINT "ProductUnit_organizationId_propertyId_fkey";

-- DropForeignKey
ALTER TABLE "ProductUnit" DROP CONSTRAINT "ProductUnit_propertyId_productId_fkey";

-- DropForeignKey
ALTER TABLE "ProductUnit" DROP CONSTRAINT "ProductUnit_propertyId_unitId_fkey";

-- DropForeignKey
ALTER TABLE "ResourceClaim" DROP CONSTRAINT "ResourceClaim_propertyId_bookingProductId_fkey";

-- DropForeignKey
ALTER TABLE "ChannelConnector" DROP CONSTRAINT "ChannelConnector_propertyId_productId_fkey";

-- DropForeignKey
ALTER TABLE "RatePlan" DROP CONSTRAINT "RatePlan_propertyId_productId_fkey";

-- DropForeignKey
ALTER TABLE "QuoteLine" DROP CONSTRAINT "QuoteLine_propertyId_productId_fkey";

-- DropForeignKey
ALTER TABLE "BookingProduct" DROP CONSTRAINT "BookingProduct_organizationId_propertyId_fkey";

-- DropForeignKey
ALTER TABLE "BookingProduct" DROP CONSTRAINT "BookingProduct_propertyId_bookingId_fkey";

-- DropForeignKey
ALTER TABLE "BookingProduct" DROP CONSTRAINT "BookingProduct_propertyId_productId_fkey";

-- DropForeignKey
ALTER TABLE "BookingProduct" DROP CONSTRAINT "BookingProduct_propertyId_ratePlanId_fkey";

-- DropIndex
DROP INDEX "ChannelConnector_propertyId_channel_productId_key";

-- AlterTable
ALTER TABLE "LegalEntity" ADD COLUMN     "bankAccountName" TEXT,
ADD COLUMN     "bankAccountNumber" TEXT,
ADD COLUMN     "bankIfsc" TEXT,
ADD COLUMN     "bankName" TEXT,
ADD COLUMN     "upiId" TEXT;

-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "mapUrl" TEXT;

-- AlterTable
ALTER TABLE "MediaAsset" DROP COLUMN "productId",
ADD COLUMN     "unitId" UUID;

-- AlterTable
ALTER TABLE "Unit" DROP COLUMN "maxAdults",
DROP COLUMN "maxChildren",
ADD COLUMN     "bedCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "icalExportToken" TEXT NOT NULL,
ADD COLUMN     "instantBook" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "kind" "UnitKind" NOT NULL,
ADD COLUMN     "parentUnitId" UUID,
ADD COLUMN     "sellOnline" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "shortDesc" TEXT,
ADD COLUMN     "slug" TEXT NOT NULL,
ALTER COLUMN "bedrooms" SET DEFAULT 0;

-- AlterTable
ALTER TABLE "ResourceClaim" DROP COLUMN "bookingProductId",
ADD COLUMN     "bookingUnitId" UUID;

-- AlterTable
ALTER TABLE "ChannelConnector" DROP COLUMN "productId",
ADD COLUMN     "lastImportCount" INTEGER,
ADD COLUMN     "unitId" UUID NOT NULL;

-- AlterTable
ALTER TABLE "ChannelReservation" ADD COLUMN     "channel" "ChannelKind" NOT NULL;

-- AlterTable
ALTER TABLE "RatePlan" DROP COLUMN "productId",
ADD COLUMN     "unitId" UUID NOT NULL;

-- AlterTable
ALTER TABLE "AddOn" DROP COLUMN "unit",
ADD COLUMN     "needsCaretaker" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "priceType" "AddOnPriceType" NOT NULL,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
-- (Coupon.appliesToKind keeps its data: the enum was renamed, not replaced)

-- AlterTable
-- (Quote.kind keeps its data: the enum was renamed, not replaced)

-- AlterTable
ALTER TABLE "QuoteLine" DROP COLUMN "productId",
ADD COLUMN     "unitId" UUID;

-- AlterTable
-- (Booking.kind keeps its data: the enum was renamed, not replaced)

-- DropTable
DROP TABLE "ProductAmenity";

-- DropTable
DROP TABLE "Product";

-- DropTable
DROP TABLE "ProductUnit";

-- DropTable
DROP TABLE "BookingProduct";

-- DropEnum
-- ProductKind was renamed to BookingKind above.

-- DropEnum
DROP TYPE "AddOnUnit";

-- CreateTable
CREATE TABLE "UnitAmenity" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "amenityId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UnitAmenity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingUnit" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "ratePlanId" UUID,
    "adults" INTEGER NOT NULL,
    "childAges" INTEGER[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingUnit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UnitAmenity_propertyId_idx" ON "UnitAmenity"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "UnitAmenity_unitId_amenityId_key" ON "UnitAmenity"("unitId", "amenityId");

-- CreateIndex
CREATE UNIQUE INDEX "BookingUnit_propertyId_id_key" ON "BookingUnit"("propertyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Unit_icalExportToken_key" ON "Unit"("icalExportToken");

-- CreateIndex
CREATE UNIQUE INDEX "Unit_propertyId_slug_key" ON "Unit"("propertyId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelConnector_propertyId_channel_unitId_key" ON "ChannelConnector"("propertyId", "channel", "unitId");

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Unit" ADD CONSTRAINT "Unit_propertyId_parentUnitId_fkey" FOREIGN KEY ("propertyId", "parentUnitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitAmenity" ADD CONSTRAINT "UnitAmenity_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitAmenity" ADD CONSTRAINT "UnitAmenity_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitAmenity" ADD CONSTRAINT "UnitAmenity_propertyId_amenityId_fkey" FOREIGN KEY ("propertyId", "amenityId") REFERENCES "Amenity"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceClaim" ADD CONSTRAINT "ResourceClaim_propertyId_bookingUnitId_fkey" FOREIGN KEY ("propertyId", "bookingUnitId") REFERENCES "BookingUnit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChannelConnector" ADD CONSTRAINT "ChannelConnector_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RatePlan" ADD CONSTRAINT "RatePlan_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteLine" ADD CONSTRAINT "QuoteLine_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingUnit" ADD CONSTRAINT "BookingUnit_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingUnit" ADD CONSTRAINT "BookingUnit_propertyId_bookingId_fkey" FOREIGN KEY ("propertyId", "bookingId") REFERENCES "Booking"("propertyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingUnit" ADD CONSTRAINT "BookingUnit_propertyId_unitId_fkey" FOREIGN KEY ("propertyId", "unitId") REFERENCES "Unit"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingUnit" ADD CONSTRAINT "BookingUnit_propertyId_ratePlanId_fkey" FOREIGN KEY ("propertyId", "ratePlanId") REFERENCES "RatePlan"("propertyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
