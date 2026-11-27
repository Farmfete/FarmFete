-- COMPOSED by tools/compose-sql-migration.mjs from prisma/sql/20261201090000_cms/. Edit the sources.

-- >>> prisma/sql/20261201090000_cms/000_structural.sql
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

-- >>> prisma/sql/20261201090000_cms/100_cms.sql
-- Owner-controlled website (ADR-0014).

-- FarmFete keeps its own look: dark green and white. Properties added later start from the
-- default (black and white) and their owner picks a theme in Admin → Website → Theme.
UPDATE "SiteSettings" s SET "theme" = '{"name":"FarmFete green","colours":{"brand":"#1f4d2b","brandDeep":"#163a20","background":"#ffffff","text":"#1a1f1b","onBrand":"#ffffff","accent":"#c9a227","soft":"#dfe8dc","buttonBg":"#1f4d2b","buttonText":"#ffffff","buttonAltText":"#1f4d2b"},"fonts":{"heading":"young-serif","subtext":"hanken","body":"hanken"},"corners":"round","headingCase":"as-written"}'::jsonb
FROM "Property" p
WHERE p."id" = s."propertyId" AND p."slug" = 'farmfete' AND s."theme" IS NULL;

-- Experiences and events get their own pages: give existing ones an address from their title.
WITH named AS (
  SELECT "id", "propertyId", "collection",
         trim(both '-' from regexp_replace(lower("title"), '[^a-z0-9]+', '-', 'g')) AS base
  FROM "ContentItem" WHERE "collection" IN ('EXPERIENCE', 'EVENT_TYPE') AND "slug" IS NULL
), numbered AS (
  SELECT "id", CASE WHEN n = 1 THEN base ELSE base || '-' || n END AS slug
  FROM (SELECT *, row_number() OVER (PARTITION BY "propertyId", "collection", base ORDER BY "id") AS n FROM named) x
)
UPDATE "ContentItem" c SET "slug" = left(numbered.slug, 60) FROM numbered WHERE c."id" = numbered."id" AND numbered.slug <> '';

-- Guest pricing (owner's change list, Nov 2026). Extra-guest charges apply per extra guest per
-- night, to adults and to children who count (age 5 and up); under-5s don't count. All editable
-- in Admin → Units and Admin → Pricing.
--   2BHK (The Vanity): 4 included, up to 6, ₹1,000 per extra guest
--   3BHK (Papa's Villa): 6 included, up to 12, ₹1,500 per extra guest
--   Entire Farm: 20 included, up to 20, no extra-guest charge
UPDATE "Unit" u SET "baseOccupancy" = v.base, "maxOccupancy" = v.max
FROM (VALUES ('the-vanity', 4, 6), ('papas-villa', 6, 12), ('entire-farm', 20, 20)) AS v(slug, base, max), "Property" p
WHERE u."slug" = v.slug AND p."id" = u."propertyId" AND p."slug" = 'farmfete';

UPDATE "UnitRate" r SET "extraAdultPaise" = v.extra, "extraChildPaise" = v.extra
FROM (VALUES ('the-vanity', 100000), ('papas-villa', 150000), ('entire-farm', 0)) AS v(slug, extra), "Unit" u, "Property" p
WHERE r."unitId" = u."id" AND r."kind" = 'STAY' AND u."slug" = v.slug AND p."id" = u."propertyId" AND p."slug" = 'farmfete';

-- Managers confirm cash handed to them (ADR-0014): existing system manager roles gain the permission.
UPDATE "Role" SET "permissions" = array_append("permissions", 'cash.handover.ack')
WHERE "baseRole" = 'MANAGER' AND "isSystem" AND NOT ('cash.handover.ack' = ANY("permissions"));

-- >>> prisma/sql/rls.generated.sql
-- GENERATED by tools/gen-rls.ts from src/lib/access/catalogue.ts. Do not edit by hand.
-- Grants cap what each Postgres role can ever touch; policies decide which rows.

-- ── Organization ────────────────────────────────────────────────
ALTER TABLE public."Organization" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Organization";
DROP POLICY IF EXISTS guest_read ON public."Organization";
DROP POLICY IF EXISTS public_read ON public."Organization";
DROP POLICY IF EXISTS member_insert ON public."Organization";
DROP POLICY IF EXISTS staff_insert ON public."Organization";
DROP POLICY IF EXISTS staff_update ON public."Organization";
DROP POLICY IF EXISTS staff_delete ON public."Organization";
REVOKE ALL ON public."Organization" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Organization" TO ff_owner;
GRANT INSERT ON public."Organization" TO ff_owner;
GRANT UPDATE ON public."Organization" TO ff_owner;
GRANT DELETE ON public."Organization" TO ff_owner;
GRANT SELECT ON public."Organization" TO ff_manager;
GRANT SELECT ON public."Organization" TO ff_custom;
GRANT SELECT ON public."Organization" TO ff_caretaker;
GRANT SELECT ON public."Organization" TO ff_kitchen;
CREATE POLICY staff_read ON public."Organization" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.is_member("id") AND (app.has_any_perm("id", ARRAY['property.read']::text[])));
CREATE POLICY staff_insert ON public."Organization" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.is_member("id") AND app.has_any_perm("id", ARRAY['org.manage']::text[]));
CREATE POLICY staff_update ON public."Organization" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.is_member("id") AND app.has_any_perm("id", ARRAY['org.manage']::text[]))
  WITH CHECK (app.is_member("id") AND app.has_any_perm("id", ARRAY['org.manage']::text[]));
CREATE POLICY staff_delete ON public."Organization" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.is_member("id") AND app.has_any_perm("id", ARRAY['org.manage']::text[]));

-- ── User ────────────────────────────────────────────────────────
ALTER TABLE public."User" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."User";
DROP POLICY IF EXISTS guest_read ON public."User";
DROP POLICY IF EXISTS public_read ON public."User";
DROP POLICY IF EXISTS member_insert ON public."User";
DROP POLICY IF EXISTS staff_insert ON public."User";
DROP POLICY IF EXISTS staff_update ON public."User";
DROP POLICY IF EXISTS staff_delete ON public."User";
REVOKE ALL ON public."User" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."User" TO ff_owner;
GRANT INSERT ON public."User" TO ff_owner;
GRANT UPDATE ("name", "phone", "lastLoginAt", "updatedAt") ON public."User" TO ff_owner;
GRANT SELECT ON public."User" TO ff_manager;
GRANT SELECT ON public."User" TO ff_custom;
GRANT SELECT ON public."User" TO ff_caretaker;
GRANT SELECT ON public."User" TO ff_kitchen;
CREATE POLICY staff_read ON public."User" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (("id" = app.uid() OR app.shares_org_with_perm("id", 'staff.read')));
CREATE POLICY staff_insert ON public."User" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.has_perm_anywhere('staff.invite') OR "id" = app.uid());
CREATE POLICY staff_update ON public."User" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.has_perm_anywhere('staff.invite') OR "id" = app.uid())
  WITH CHECK (app.has_perm_anywhere('staff.invite') OR "id" = app.uid());

-- ── WebhookEvent ────────────────────────────────────────────────
ALTER TABLE public."WebhookEvent" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."WebhookEvent";
DROP POLICY IF EXISTS guest_read ON public."WebhookEvent";
DROP POLICY IF EXISTS public_read ON public."WebhookEvent";
DROP POLICY IF EXISTS member_insert ON public."WebhookEvent";
DROP POLICY IF EXISTS staff_insert ON public."WebhookEvent";
DROP POLICY IF EXISTS staff_update ON public."WebhookEvent";
DROP POLICY IF EXISTS staff_delete ON public."WebhookEvent";
REVOKE ALL ON public."WebhookEvent" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
-- system table: no app role has any access

-- ── LegalEntity ─────────────────────────────────────────────────
ALTER TABLE public."LegalEntity" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."LegalEntity";
DROP POLICY IF EXISTS guest_read ON public."LegalEntity";
DROP POLICY IF EXISTS public_read ON public."LegalEntity";
DROP POLICY IF EXISTS member_insert ON public."LegalEntity";
DROP POLICY IF EXISTS staff_insert ON public."LegalEntity";
DROP POLICY IF EXISTS staff_update ON public."LegalEntity";
DROP POLICY IF EXISTS staff_delete ON public."LegalEntity";
REVOKE ALL ON public."LegalEntity" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."LegalEntity" TO ff_owner;
GRANT INSERT ON public."LegalEntity" TO ff_owner;
GRANT UPDATE ON public."LegalEntity" TO ff_owner;
GRANT DELETE ON public."LegalEntity" TO ff_owner;
GRANT SELECT ON public."LegalEntity" TO ff_manager;
GRANT SELECT ON public."LegalEntity" TO ff_custom;
GRANT SELECT ON public."LegalEntity" TO ff_caretaker;
GRANT SELECT ON public."LegalEntity" TO ff_kitchen;
CREATE POLICY staff_read ON public."LegalEntity" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.is_member("organizationId") AND (app.has_any_perm("organizationId", ARRAY['property.read']::text[])));
CREATE POLICY staff_insert ON public."LegalEntity" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.is_member("organizationId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_update ON public."LegalEntity" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.is_member("organizationId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]))
  WITH CHECK (app.is_member("organizationId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_delete ON public."LegalEntity" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.is_member("organizationId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));

-- ── Property ────────────────────────────────────────────────────
ALTER TABLE public."Property" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Property";
DROP POLICY IF EXISTS guest_read ON public."Property";
DROP POLICY IF EXISTS public_read ON public."Property";
DROP POLICY IF EXISTS member_insert ON public."Property";
DROP POLICY IF EXISTS staff_insert ON public."Property";
DROP POLICY IF EXISTS staff_update ON public."Property";
DROP POLICY IF EXISTS staff_delete ON public."Property";
REVOKE ALL ON public."Property" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Property" TO ff_owner;
GRANT INSERT ON public."Property" TO ff_owner;
GRANT UPDATE ON public."Property" TO ff_owner;
GRANT DELETE ON public."Property" TO ff_owner;
GRANT SELECT ON public."Property" TO ff_manager;
GRANT SELECT ON public."Property" TO ff_custom;
GRANT SELECT ON public."Property" TO ff_caretaker;
GRANT SELECT ON public."Property" TO ff_kitchen;
GRANT SELECT ON public."Property" TO ff_guest;
GRANT SELECT ON public."Property" TO ff_anon;
CREATE POLICY staff_read ON public."Property" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "id") AND (app.has_any_perm("organizationId", ARRAY['property.read']::text[])));
CREATE POLICY guest_read ON public."Property" FOR SELECT TO ff_guest
  USING ("isActive");
CREATE POLICY public_read ON public."Property" FOR SELECT TO ff_anon, ff_guest
  USING ("isActive");
CREATE POLICY staff_insert ON public."Property" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "id") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_update ON public."Property" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "id") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "id") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_delete ON public."Property" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "id") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));

-- ── PropertyEntityPeriod ────────────────────────────────────────
ALTER TABLE public."PropertyEntityPeriod" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."PropertyEntityPeriod";
DROP POLICY IF EXISTS guest_read ON public."PropertyEntityPeriod";
DROP POLICY IF EXISTS public_read ON public."PropertyEntityPeriod";
DROP POLICY IF EXISTS member_insert ON public."PropertyEntityPeriod";
DROP POLICY IF EXISTS staff_insert ON public."PropertyEntityPeriod";
DROP POLICY IF EXISTS staff_update ON public."PropertyEntityPeriod";
DROP POLICY IF EXISTS staff_delete ON public."PropertyEntityPeriod";
REVOKE ALL ON public."PropertyEntityPeriod" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."PropertyEntityPeriod" TO ff_owner;
GRANT INSERT ON public."PropertyEntityPeriod" TO ff_owner;
GRANT UPDATE ON public."PropertyEntityPeriod" TO ff_owner;
GRANT DELETE ON public."PropertyEntityPeriod" TO ff_owner;
CREATE POLICY staff_read ON public."PropertyEntityPeriod" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read']::text[])));
CREATE POLICY staff_insert ON public."PropertyEntityPeriod" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['org.manage']::text[]));
CREATE POLICY staff_update ON public."PropertyEntityPeriod" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['org.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['org.manage']::text[]));
CREATE POLICY staff_delete ON public."PropertyEntityPeriod" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['org.manage']::text[]));

-- ── Role ────────────────────────────────────────────────────────
ALTER TABLE public."Role" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Role";
DROP POLICY IF EXISTS guest_read ON public."Role";
DROP POLICY IF EXISTS public_read ON public."Role";
DROP POLICY IF EXISTS member_insert ON public."Role";
DROP POLICY IF EXISTS staff_insert ON public."Role";
DROP POLICY IF EXISTS staff_update ON public."Role";
DROP POLICY IF EXISTS staff_delete ON public."Role";
REVOKE ALL ON public."Role" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Role" TO ff_owner;
GRANT INSERT ON public."Role" TO ff_owner;
GRANT UPDATE ON public."Role" TO ff_owner;
GRANT DELETE ON public."Role" TO ff_owner;
GRANT SELECT ON public."Role" TO ff_manager;
GRANT SELECT ON public."Role" TO ff_custom;
GRANT SELECT ON public."Role" TO ff_caretaker;
GRANT SELECT ("id", "organizationId", "key", "name", "baseRole", "permissions", "maxDiscountBp", "maxEventDiscountBp", "isSystem", "createdAt", "updatedAt") ON public."Role" TO ff_kitchen;
CREATE POLICY staff_read ON public."Role" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.is_member("organizationId") AND (app.has_any_perm("organizationId", ARRAY['staff.read']::text[]) OR (app.has_perm("organizationId", 'people.self') AND "id" = app.my_role_id("organizationId"))));
CREATE POLICY staff_insert ON public."Role" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.is_member("organizationId") AND app.has_any_perm("organizationId", ARRAY['staff.manage']::text[]));
CREATE POLICY staff_update ON public."Role" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.is_member("organizationId") AND app.has_any_perm("organizationId", ARRAY['staff.manage']::text[]))
  WITH CHECK (app.is_member("organizationId") AND app.has_any_perm("organizationId", ARRAY['staff.manage']::text[]));
CREATE POLICY staff_delete ON public."Role" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.is_member("organizationId") AND app.has_any_perm("organizationId", ARRAY['staff.manage']::text[]));

-- ── Membership ──────────────────────────────────────────────────
ALTER TABLE public."Membership" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Membership";
DROP POLICY IF EXISTS guest_read ON public."Membership";
DROP POLICY IF EXISTS public_read ON public."Membership";
DROP POLICY IF EXISTS member_insert ON public."Membership";
DROP POLICY IF EXISTS staff_insert ON public."Membership";
DROP POLICY IF EXISTS staff_update ON public."Membership";
DROP POLICY IF EXISTS staff_delete ON public."Membership";
REVOKE ALL ON public."Membership" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Membership" TO ff_owner;
GRANT INSERT ON public."Membership" TO ff_owner;
GRANT UPDATE ON public."Membership" TO ff_owner;
GRANT DELETE ON public."Membership" TO ff_owner;
GRANT SELECT ON public."Membership" TO ff_manager;
GRANT SELECT ON public."Membership" TO ff_custom;
GRANT SELECT ON public."Membership" TO ff_caretaker;
GRANT SELECT ON public."Membership" TO ff_kitchen;
CREATE POLICY staff_read ON public."Membership" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.is_member("organizationId") AND (app.has_any_perm("organizationId", ARRAY['staff.read']::text[]) OR (app.has_perm("organizationId", 'people.self') AND "userId" = app.uid())));
CREATE POLICY staff_insert ON public."Membership" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.is_member("organizationId") AND app.has_any_perm("organizationId", ARRAY['staff.invite', 'staff.manage']::text[]));
CREATE POLICY staff_update ON public."Membership" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.is_member("organizationId") AND app.has_any_perm("organizationId", ARRAY['staff.invite', 'staff.manage']::text[]))
  WITH CHECK (app.is_member("organizationId") AND app.has_any_perm("organizationId", ARRAY['staff.invite', 'staff.manage']::text[]));
CREATE POLICY staff_delete ON public."Membership" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.is_member("organizationId") AND app.has_any_perm("organizationId", ARRAY['staff.invite', 'staff.manage']::text[]));

-- ── MembershipProperty ──────────────────────────────────────────
ALTER TABLE public."MembershipProperty" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."MembershipProperty";
DROP POLICY IF EXISTS guest_read ON public."MembershipProperty";
DROP POLICY IF EXISTS public_read ON public."MembershipProperty";
DROP POLICY IF EXISTS member_insert ON public."MembershipProperty";
DROP POLICY IF EXISTS staff_insert ON public."MembershipProperty";
DROP POLICY IF EXISTS staff_update ON public."MembershipProperty";
DROP POLICY IF EXISTS staff_delete ON public."MembershipProperty";
REVOKE ALL ON public."MembershipProperty" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."MembershipProperty" TO ff_owner;
GRANT INSERT ON public."MembershipProperty" TO ff_owner;
GRANT UPDATE ON public."MembershipProperty" TO ff_owner;
GRANT DELETE ON public."MembershipProperty" TO ff_owner;
GRANT SELECT ON public."MembershipProperty" TO ff_manager;
GRANT SELECT ON public."MembershipProperty" TO ff_custom;
GRANT SELECT ON public."MembershipProperty" TO ff_caretaker;
GRANT SELECT ON public."MembershipProperty" TO ff_kitchen;
CREATE POLICY staff_read ON public."MembershipProperty" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['staff.read']::text[]) OR (app.has_perm("organizationId", 'people.self') AND "membershipId" = app.membership_id("organizationId"))));
CREATE POLICY staff_insert ON public."MembershipProperty" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['staff.manage']::text[]));
CREATE POLICY staff_update ON public."MembershipProperty" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['staff.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['staff.manage']::text[]));
CREATE POLICY staff_delete ON public."MembershipProperty" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['staff.manage']::text[]));

-- ── AuditLog ────────────────────────────────────────────────────
ALTER TABLE public."AuditLog" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."AuditLog";
DROP POLICY IF EXISTS guest_read ON public."AuditLog";
DROP POLICY IF EXISTS public_read ON public."AuditLog";
DROP POLICY IF EXISTS member_insert ON public."AuditLog";
DROP POLICY IF EXISTS staff_insert ON public."AuditLog";
DROP POLICY IF EXISTS staff_update ON public."AuditLog";
DROP POLICY IF EXISTS staff_delete ON public."AuditLog";
REVOKE ALL ON public."AuditLog" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."AuditLog" TO ff_owner;
GRANT INSERT ON public."AuditLog" TO ff_owner;
GRANT INSERT ON public."AuditLog" TO ff_manager;
GRANT INSERT ON public."AuditLog" TO ff_custom;
GRANT INSERT ON public."AuditLog" TO ff_caretaker;
GRANT INSERT ON public."AuditLog" TO ff_kitchen;
GRANT INSERT ON public."AuditLog" TO ff_guest;
CREATE POLICY staff_read ON public."AuditLog" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['audit.read']::text[])));
CREATE POLICY member_insert ON public."AuditLog" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest
  WITH CHECK (app.is_member("organizationId") OR app.is_guest_of("organizationId"));

-- ── SupportAccessGrant ──────────────────────────────────────────
ALTER TABLE public."SupportAccessGrant" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."SupportAccessGrant";
DROP POLICY IF EXISTS guest_read ON public."SupportAccessGrant";
DROP POLICY IF EXISTS public_read ON public."SupportAccessGrant";
DROP POLICY IF EXISTS member_insert ON public."SupportAccessGrant";
DROP POLICY IF EXISTS staff_insert ON public."SupportAccessGrant";
DROP POLICY IF EXISTS staff_update ON public."SupportAccessGrant";
DROP POLICY IF EXISTS staff_delete ON public."SupportAccessGrant";
REVOKE ALL ON public."SupportAccessGrant" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."SupportAccessGrant" TO ff_owner;
GRANT INSERT ON public."SupportAccessGrant" TO ff_owner;
GRANT UPDATE ON public."SupportAccessGrant" TO ff_owner;
GRANT DELETE ON public."SupportAccessGrant" TO ff_owner;
CREATE POLICY staff_read ON public."SupportAccessGrant" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['org.manage']::text[])));
CREATE POLICY staff_insert ON public."SupportAccessGrant" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['org.manage']::text[]));
CREATE POLICY staff_update ON public."SupportAccessGrant" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['org.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['org.manage']::text[]));
CREATE POLICY staff_delete ON public."SupportAccessGrant" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['org.manage']::text[]));

-- ── DecisionRecord ──────────────────────────────────────────────
ALTER TABLE public."DecisionRecord" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."DecisionRecord";
DROP POLICY IF EXISTS guest_read ON public."DecisionRecord";
DROP POLICY IF EXISTS public_read ON public."DecisionRecord";
DROP POLICY IF EXISTS member_insert ON public."DecisionRecord";
DROP POLICY IF EXISTS staff_insert ON public."DecisionRecord";
DROP POLICY IF EXISTS staff_update ON public."DecisionRecord";
DROP POLICY IF EXISTS staff_delete ON public."DecisionRecord";
REVOKE ALL ON public."DecisionRecord" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."DecisionRecord" TO ff_owner;
GRANT INSERT ON public."DecisionRecord" TO ff_owner;
GRANT UPDATE ON public."DecisionRecord" TO ff_owner;
GRANT DELETE ON public."DecisionRecord" TO ff_owner;
CREATE POLICY staff_read ON public."DecisionRecord" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['decision.manage']::text[])));
CREATE POLICY staff_insert ON public."DecisionRecord" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['decision.manage']::text[]));
CREATE POLICY staff_update ON public."DecisionRecord" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['decision.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['decision.manage']::text[]));
CREATE POLICY staff_delete ON public."DecisionRecord" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['decision.manage']::text[]));

-- ── NumberSequence ──────────────────────────────────────────────
ALTER TABLE public."NumberSequence" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."NumberSequence";
DROP POLICY IF EXISTS guest_read ON public."NumberSequence";
DROP POLICY IF EXISTS public_read ON public."NumberSequence";
DROP POLICY IF EXISTS member_insert ON public."NumberSequence";
DROP POLICY IF EXISTS staff_insert ON public."NumberSequence";
DROP POLICY IF EXISTS staff_update ON public."NumberSequence";
DROP POLICY IF EXISTS staff_delete ON public."NumberSequence";
REVOKE ALL ON public."NumberSequence" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."NumberSequence" TO ff_owner;
GRANT INSERT ON public."NumberSequence" TO ff_owner;
GRANT UPDATE ON public."NumberSequence" TO ff_owner;
GRANT DELETE ON public."NumberSequence" TO ff_owner;
GRANT SELECT ON public."NumberSequence" TO ff_manager;
GRANT INSERT ON public."NumberSequence" TO ff_manager;
GRANT UPDATE ON public."NumberSequence" TO ff_manager;
GRANT DELETE ON public."NumberSequence" TO ff_manager;
GRANT SELECT ON public."NumberSequence" TO ff_custom;
GRANT INSERT ON public."NumberSequence" TO ff_custom;
GRANT UPDATE ON public."NumberSequence" TO ff_custom;
GRANT DELETE ON public."NumberSequence" TO ff_custom;
CREATE POLICY staff_read ON public."NumberSequence" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['booking.manage', 'invoice.manage']::text[])));
CREATE POLICY staff_insert ON public."NumberSequence" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'invoice.manage']::text[]));
CREATE POLICY staff_update ON public."NumberSequence" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'invoice.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'invoice.manage']::text[]));
CREATE POLICY staff_delete ON public."NumberSequence" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'invoice.manage']::text[]));

-- ── IdempotencyKey ──────────────────────────────────────────────
ALTER TABLE public."IdempotencyKey" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."IdempotencyKey";
DROP POLICY IF EXISTS guest_read ON public."IdempotencyKey";
DROP POLICY IF EXISTS public_read ON public."IdempotencyKey";
DROP POLICY IF EXISTS member_insert ON public."IdempotencyKey";
DROP POLICY IF EXISTS staff_insert ON public."IdempotencyKey";
DROP POLICY IF EXISTS staff_update ON public."IdempotencyKey";
DROP POLICY IF EXISTS staff_delete ON public."IdempotencyKey";
REVOKE ALL ON public."IdempotencyKey" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."IdempotencyKey" TO ff_owner;
GRANT INSERT ON public."IdempotencyKey" TO ff_owner;
GRANT SELECT ON public."IdempotencyKey" TO ff_manager;
GRANT INSERT ON public."IdempotencyKey" TO ff_manager;
GRANT SELECT ON public."IdempotencyKey" TO ff_custom;
GRANT INSERT ON public."IdempotencyKey" TO ff_custom;
GRANT SELECT ON public."IdempotencyKey" TO ff_caretaker;
GRANT INSERT ON public."IdempotencyKey" TO ff_caretaker;
GRANT SELECT ON public."IdempotencyKey" TO ff_kitchen;
GRANT INSERT ON public."IdempotencyKey" TO ff_kitchen;
GRANT INSERT ON public."IdempotencyKey" TO ff_guest;
CREATE POLICY staff_read ON public."IdempotencyKey" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND ((app.has_perm("organizationId", 'people.self') AND "membershipId" = app.membership_id("organizationId"))));
CREATE POLICY member_insert ON public."IdempotencyKey" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest
  WITH CHECK (app.is_member("organizationId") OR app.is_guest_of("organizationId"));

-- ── Page ────────────────────────────────────────────────────────
ALTER TABLE public."Page" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Page";
DROP POLICY IF EXISTS guest_read ON public."Page";
DROP POLICY IF EXISTS public_read ON public."Page";
DROP POLICY IF EXISTS member_insert ON public."Page";
DROP POLICY IF EXISTS staff_insert ON public."Page";
DROP POLICY IF EXISTS staff_update ON public."Page";
DROP POLICY IF EXISTS staff_delete ON public."Page";
REVOKE ALL ON public."Page" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Page" TO ff_owner;
GRANT INSERT ON public."Page" TO ff_owner;
GRANT UPDATE ON public."Page" TO ff_owner;
GRANT DELETE ON public."Page" TO ff_owner;
GRANT SELECT ON public."Page" TO ff_manager;
GRANT SELECT ON public."Page" TO ff_custom;
GRANT SELECT ON public."Page" TO ff_caretaker;
GRANT SELECT ON public."Page" TO ff_kitchen;
GRANT SELECT ON public."Page" TO ff_guest;
GRANT SELECT ON public."Page" TO ff_anon;
CREATE POLICY staff_read ON public."Page" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['property.read']::text[])));
CREATE POLICY public_read ON public."Page" FOR SELECT TO ff_anon, ff_guest
  USING ("status" = 'PUBLISHED');
CREATE POLICY staff_insert ON public."Page" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]));
CREATE POLICY staff_update ON public."Page" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]));
CREATE POLICY staff_delete ON public."Page" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]));

-- ── MediaAsset ──────────────────────────────────────────────────
ALTER TABLE public."MediaAsset" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."MediaAsset";
DROP POLICY IF EXISTS guest_read ON public."MediaAsset";
DROP POLICY IF EXISTS public_read ON public."MediaAsset";
DROP POLICY IF EXISTS member_insert ON public."MediaAsset";
DROP POLICY IF EXISTS staff_insert ON public."MediaAsset";
DROP POLICY IF EXISTS staff_update ON public."MediaAsset";
DROP POLICY IF EXISTS staff_delete ON public."MediaAsset";
REVOKE ALL ON public."MediaAsset" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."MediaAsset" TO ff_owner;
GRANT INSERT ON public."MediaAsset" TO ff_owner;
GRANT UPDATE ON public."MediaAsset" TO ff_owner;
GRANT DELETE ON public."MediaAsset" TO ff_owner;
GRANT SELECT ON public."MediaAsset" TO ff_manager;
GRANT INSERT ON public."MediaAsset" TO ff_manager;
GRANT UPDATE ON public."MediaAsset" TO ff_manager;
GRANT DELETE ON public."MediaAsset" TO ff_manager;
GRANT SELECT ON public."MediaAsset" TO ff_custom;
GRANT INSERT ON public."MediaAsset" TO ff_custom;
GRANT UPDATE ON public."MediaAsset" TO ff_custom;
GRANT DELETE ON public."MediaAsset" TO ff_custom;
GRANT SELECT ON public."MediaAsset" TO ff_caretaker;
GRANT INSERT ON public."MediaAsset" TO ff_caretaker;
GRANT UPDATE ON public."MediaAsset" TO ff_caretaker;
GRANT DELETE ON public."MediaAsset" TO ff_caretaker;
GRANT SELECT ON public."MediaAsset" TO ff_kitchen;
GRANT INSERT ON public."MediaAsset" TO ff_kitchen;
GRANT UPDATE ON public."MediaAsset" TO ff_kitchen;
GRANT DELETE ON public."MediaAsset" TO ff_kitchen;
GRANT SELECT ON public."MediaAsset" TO ff_guest;
GRANT SELECT ON public."MediaAsset" TO ff_anon;
CREATE POLICY staff_read ON public."MediaAsset" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['media.private']::text[]) OR (app.has_perm("organizationId", 'property.read') AND (NOT "isPrivate" OR "uploadedByMembershipId" = app.membership_id("organizationId")))));
CREATE POLICY public_read ON public."MediaAsset" FOR SELECT TO ff_anon, ff_guest
  USING (NOT "isPrivate" AND "deletedAt" IS NULL);
CREATE POLICY staff_insert ON public."MediaAsset" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage', 'task.work', 'booking.checkin', 'expense.submit']::text[]));
CREATE POLICY staff_update ON public."MediaAsset" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage', 'task.work', 'booking.checkin', 'expense.submit']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage', 'task.work', 'booking.checkin', 'expense.submit']::text[]));
CREATE POLICY staff_delete ON public."MediaAsset" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage', 'task.work', 'booking.checkin', 'expense.submit']::text[]));

-- ── Amenity ─────────────────────────────────────────────────────
ALTER TABLE public."Amenity" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Amenity";
DROP POLICY IF EXISTS guest_read ON public."Amenity";
DROP POLICY IF EXISTS public_read ON public."Amenity";
DROP POLICY IF EXISTS member_insert ON public."Amenity";
DROP POLICY IF EXISTS staff_insert ON public."Amenity";
DROP POLICY IF EXISTS staff_update ON public."Amenity";
DROP POLICY IF EXISTS staff_delete ON public."Amenity";
REVOKE ALL ON public."Amenity" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Amenity" TO ff_owner;
GRANT INSERT ON public."Amenity" TO ff_owner;
GRANT UPDATE ON public."Amenity" TO ff_owner;
GRANT DELETE ON public."Amenity" TO ff_owner;
GRANT SELECT ON public."Amenity" TO ff_manager;
GRANT SELECT ON public."Amenity" TO ff_custom;
GRANT SELECT ON public."Amenity" TO ff_caretaker;
GRANT SELECT ON public."Amenity" TO ff_kitchen;
GRANT SELECT ON public."Amenity" TO ff_guest;
GRANT SELECT ON public."Amenity" TO ff_anon;
CREATE POLICY staff_read ON public."Amenity" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['property.read']::text[])));
CREATE POLICY public_read ON public."Amenity" FOR SELECT TO ff_anon, ff_guest
  USING (true);
CREATE POLICY staff_insert ON public."Amenity" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_update ON public."Amenity" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_delete ON public."Amenity" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));

-- ── Faq ─────────────────────────────────────────────────────────
ALTER TABLE public."Faq" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Faq";
DROP POLICY IF EXISTS guest_read ON public."Faq";
DROP POLICY IF EXISTS public_read ON public."Faq";
DROP POLICY IF EXISTS member_insert ON public."Faq";
DROP POLICY IF EXISTS staff_insert ON public."Faq";
DROP POLICY IF EXISTS staff_update ON public."Faq";
DROP POLICY IF EXISTS staff_delete ON public."Faq";
REVOKE ALL ON public."Faq" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Faq" TO ff_owner;
GRANT INSERT ON public."Faq" TO ff_owner;
GRANT UPDATE ON public."Faq" TO ff_owner;
GRANT DELETE ON public."Faq" TO ff_owner;
GRANT SELECT ON public."Faq" TO ff_manager;
GRANT SELECT ON public."Faq" TO ff_custom;
GRANT SELECT ON public."Faq" TO ff_caretaker;
GRANT SELECT ON public."Faq" TO ff_kitchen;
GRANT SELECT ON public."Faq" TO ff_guest;
GRANT SELECT ON public."Faq" TO ff_anon;
CREATE POLICY staff_read ON public."Faq" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['property.read']::text[])));
CREATE POLICY public_read ON public."Faq" FOR SELECT TO ff_anon, ff_guest
  USING ("isPublished");
CREATE POLICY staff_insert ON public."Faq" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]));
CREATE POLICY staff_update ON public."Faq" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]));
CREATE POLICY staff_delete ON public."Faq" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]));

-- ── Policy ──────────────────────────────────────────────────────
ALTER TABLE public."Policy" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Policy";
DROP POLICY IF EXISTS guest_read ON public."Policy";
DROP POLICY IF EXISTS public_read ON public."Policy";
DROP POLICY IF EXISTS member_insert ON public."Policy";
DROP POLICY IF EXISTS staff_insert ON public."Policy";
DROP POLICY IF EXISTS staff_update ON public."Policy";
DROP POLICY IF EXISTS staff_delete ON public."Policy";
REVOKE ALL ON public."Policy" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Policy" TO ff_owner;
GRANT INSERT ON public."Policy" TO ff_owner;
GRANT UPDATE ON public."Policy" TO ff_owner;
GRANT DELETE ON public."Policy" TO ff_owner;
GRANT SELECT ON public."Policy" TO ff_manager;
GRANT SELECT ON public."Policy" TO ff_custom;
GRANT SELECT ON public."Policy" TO ff_caretaker;
GRANT SELECT ON public."Policy" TO ff_kitchen;
GRANT SELECT ON public."Policy" TO ff_guest;
GRANT SELECT ON public."Policy" TO ff_anon;
CREATE POLICY staff_read ON public."Policy" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['property.read']::text[])));
CREATE POLICY public_read ON public."Policy" FOR SELECT TO ff_anon, ff_guest
  USING ("status" = 'APPROVED');
CREATE POLICY staff_insert ON public."Policy" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_update ON public."Policy" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_delete ON public."Policy" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));

-- ── Unit ────────────────────────────────────────────────────────
ALTER TABLE public."Unit" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Unit";
DROP POLICY IF EXISTS guest_read ON public."Unit";
DROP POLICY IF EXISTS public_read ON public."Unit";
DROP POLICY IF EXISTS member_insert ON public."Unit";
DROP POLICY IF EXISTS staff_insert ON public."Unit";
DROP POLICY IF EXISTS staff_update ON public."Unit";
DROP POLICY IF EXISTS staff_delete ON public."Unit";
REVOKE ALL ON public."Unit" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Unit" TO ff_owner;
GRANT INSERT ON public."Unit" TO ff_owner;
GRANT UPDATE ON public."Unit" TO ff_owner;
GRANT DELETE ON public."Unit" TO ff_owner;
GRANT SELECT ON public."Unit" TO ff_manager;
GRANT INSERT ON public."Unit" TO ff_manager;
GRANT UPDATE ON public."Unit" TO ff_manager;
GRANT DELETE ON public."Unit" TO ff_manager;
GRANT SELECT ON public."Unit" TO ff_custom;
GRANT INSERT ON public."Unit" TO ff_custom;
GRANT UPDATE ON public."Unit" TO ff_custom;
GRANT DELETE ON public."Unit" TO ff_custom;
GRANT SELECT ON public."Unit" TO ff_caretaker;
GRANT SELECT ON public."Unit" TO ff_kitchen;
GRANT SELECT ON public."Unit" TO ff_guest;
GRANT SELECT ON public."Unit" TO ff_anon;
CREATE POLICY staff_read ON public."Unit" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['inventory.read']::text[])));
CREATE POLICY guest_read ON public."Unit" FOR SELECT TO ff_guest
  USING ("isActive");
CREATE POLICY public_read ON public."Unit" FOR SELECT TO ff_anon, ff_guest
  USING ("isActive");
CREATE POLICY staff_insert ON public."Unit" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage', 'inventory.manage']::text[]));
CREATE POLICY staff_update ON public."Unit" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage', 'inventory.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage', 'inventory.manage']::text[]));
CREATE POLICY staff_delete ON public."Unit" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage', 'inventory.manage']::text[]));

-- ── UnitAmenity ─────────────────────────────────────────────────
ALTER TABLE public."UnitAmenity" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."UnitAmenity";
DROP POLICY IF EXISTS guest_read ON public."UnitAmenity";
DROP POLICY IF EXISTS public_read ON public."UnitAmenity";
DROP POLICY IF EXISTS member_insert ON public."UnitAmenity";
DROP POLICY IF EXISTS staff_insert ON public."UnitAmenity";
DROP POLICY IF EXISTS staff_update ON public."UnitAmenity";
DROP POLICY IF EXISTS staff_delete ON public."UnitAmenity";
REVOKE ALL ON public."UnitAmenity" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."UnitAmenity" TO ff_owner;
GRANT INSERT ON public."UnitAmenity" TO ff_owner;
GRANT UPDATE ON public."UnitAmenity" TO ff_owner;
GRANT DELETE ON public."UnitAmenity" TO ff_owner;
GRANT SELECT ON public."UnitAmenity" TO ff_manager;
GRANT SELECT ON public."UnitAmenity" TO ff_custom;
GRANT SELECT ON public."UnitAmenity" TO ff_caretaker;
GRANT SELECT ON public."UnitAmenity" TO ff_kitchen;
GRANT SELECT ON public."UnitAmenity" TO ff_guest;
GRANT SELECT ON public."UnitAmenity" TO ff_anon;
CREATE POLICY staff_read ON public."UnitAmenity" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['property.read']::text[])));
CREATE POLICY public_read ON public."UnitAmenity" FOR SELECT TO ff_anon, ff_guest
  USING (true);
CREATE POLICY staff_insert ON public."UnitAmenity" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_update ON public."UnitAmenity" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_delete ON public."UnitAmenity" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));

-- ── ResourceClaim ───────────────────────────────────────────────
ALTER TABLE public."ResourceClaim" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ResourceClaim";
DROP POLICY IF EXISTS guest_read ON public."ResourceClaim";
DROP POLICY IF EXISTS public_read ON public."ResourceClaim";
DROP POLICY IF EXISTS member_insert ON public."ResourceClaim";
DROP POLICY IF EXISTS staff_insert ON public."ResourceClaim";
DROP POLICY IF EXISTS staff_update ON public."ResourceClaim";
DROP POLICY IF EXISTS staff_delete ON public."ResourceClaim";
REVOKE ALL ON public."ResourceClaim" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ResourceClaim" TO ff_owner;
GRANT INSERT ON public."ResourceClaim" TO ff_owner;
GRANT UPDATE ON public."ResourceClaim" TO ff_owner;
GRANT DELETE ON public."ResourceClaim" TO ff_owner;
GRANT SELECT ON public."ResourceClaim" TO ff_manager;
GRANT INSERT ON public."ResourceClaim" TO ff_manager;
GRANT UPDATE ON public."ResourceClaim" TO ff_manager;
GRANT DELETE ON public."ResourceClaim" TO ff_manager;
GRANT SELECT ON public."ResourceClaim" TO ff_custom;
GRANT INSERT ON public."ResourceClaim" TO ff_custom;
GRANT UPDATE ON public."ResourceClaim" TO ff_custom;
GRANT DELETE ON public."ResourceClaim" TO ff_custom;
GRANT SELECT ON public."ResourceClaim" TO ff_caretaker;
GRANT SELECT ON public."ResourceClaim" TO ff_kitchen;
CREATE POLICY staff_read ON public."ResourceClaim" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['inventory.read']::text[])));
CREATE POLICY staff_insert ON public."ResourceClaim" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['inventory.claim']::text[]));
CREATE POLICY staff_update ON public."ResourceClaim" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['inventory.claim']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['inventory.claim']::text[]));
CREATE POLICY staff_delete ON public."ResourceClaim" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['inventory.claim']::text[]));

-- ── InventoryBlock ──────────────────────────────────────────────
ALTER TABLE public."InventoryBlock" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."InventoryBlock";
DROP POLICY IF EXISTS guest_read ON public."InventoryBlock";
DROP POLICY IF EXISTS public_read ON public."InventoryBlock";
DROP POLICY IF EXISTS member_insert ON public."InventoryBlock";
DROP POLICY IF EXISTS staff_insert ON public."InventoryBlock";
DROP POLICY IF EXISTS staff_update ON public."InventoryBlock";
DROP POLICY IF EXISTS staff_delete ON public."InventoryBlock";
REVOKE ALL ON public."InventoryBlock" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."InventoryBlock" TO ff_owner;
GRANT INSERT ON public."InventoryBlock" TO ff_owner;
GRANT UPDATE ON public."InventoryBlock" TO ff_owner;
GRANT DELETE ON public."InventoryBlock" TO ff_owner;
GRANT SELECT ON public."InventoryBlock" TO ff_manager;
GRANT INSERT ON public."InventoryBlock" TO ff_manager;
GRANT UPDATE ON public."InventoryBlock" TO ff_manager;
GRANT DELETE ON public."InventoryBlock" TO ff_manager;
GRANT SELECT ON public."InventoryBlock" TO ff_custom;
GRANT INSERT ON public."InventoryBlock" TO ff_custom;
GRANT UPDATE ON public."InventoryBlock" TO ff_custom;
GRANT DELETE ON public."InventoryBlock" TO ff_custom;
GRANT SELECT ON public."InventoryBlock" TO ff_caretaker;
GRANT SELECT ON public."InventoryBlock" TO ff_kitchen;
CREATE POLICY staff_read ON public."InventoryBlock" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['inventory.read']::text[])));
CREATE POLICY staff_insert ON public."InventoryBlock" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['inventory.manage']::text[]));
CREATE POLICY staff_update ON public."InventoryBlock" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['inventory.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['inventory.manage']::text[]));
CREATE POLICY staff_delete ON public."InventoryBlock" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['inventory.manage']::text[]));

-- ── ChannelConnector ────────────────────────────────────────────
ALTER TABLE public."ChannelConnector" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ChannelConnector";
DROP POLICY IF EXISTS guest_read ON public."ChannelConnector";
DROP POLICY IF EXISTS public_read ON public."ChannelConnector";
DROP POLICY IF EXISTS member_insert ON public."ChannelConnector";
DROP POLICY IF EXISTS staff_insert ON public."ChannelConnector";
DROP POLICY IF EXISTS staff_update ON public."ChannelConnector";
DROP POLICY IF EXISTS staff_delete ON public."ChannelConnector";
REVOKE ALL ON public."ChannelConnector" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ChannelConnector" TO ff_owner;
GRANT INSERT ON public."ChannelConnector" TO ff_owner;
GRANT UPDATE ON public."ChannelConnector" TO ff_owner;
GRANT DELETE ON public."ChannelConnector" TO ff_owner;
CREATE POLICY staff_read ON public."ChannelConnector" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['property.manage']::text[])));
CREATE POLICY staff_insert ON public."ChannelConnector" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_update ON public."ChannelConnector" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_delete ON public."ChannelConnector" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));

-- ── ChannelReservation ──────────────────────────────────────────
ALTER TABLE public."ChannelReservation" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ChannelReservation";
DROP POLICY IF EXISTS guest_read ON public."ChannelReservation";
DROP POLICY IF EXISTS public_read ON public."ChannelReservation";
DROP POLICY IF EXISTS member_insert ON public."ChannelReservation";
DROP POLICY IF EXISTS staff_insert ON public."ChannelReservation";
DROP POLICY IF EXISTS staff_update ON public."ChannelReservation";
DROP POLICY IF EXISTS staff_delete ON public."ChannelReservation";
REVOKE ALL ON public."ChannelReservation" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ChannelReservation" TO ff_owner;
GRANT INSERT ON public."ChannelReservation" TO ff_owner;
GRANT UPDATE ON public."ChannelReservation" TO ff_owner;
GRANT DELETE ON public."ChannelReservation" TO ff_owner;
GRANT SELECT ON public."ChannelReservation" TO ff_manager;
GRANT SELECT ON public."ChannelReservation" TO ff_custom;
GRANT SELECT ON public."ChannelReservation" TO ff_caretaker;
GRANT SELECT ("id", "organizationId", "propertyId", "connectorId", "channel", "externalId", "startAt", "endAt", "guestName", "status", "bookingId", "approvedByMembershipId", "lastSeenAt", "raw", "createdAt", "updatedAt") ON public."ChannelReservation" TO ff_kitchen;
CREATE POLICY staff_read ON public."ChannelReservation" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['inventory.read']::text[])));
CREATE POLICY staff_insert ON public."ChannelReservation" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_update ON public."ChannelReservation" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_delete ON public."ChannelReservation" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));

-- ── MealPlanDef ─────────────────────────────────────────────────
ALTER TABLE public."MealPlanDef" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."MealPlanDef";
DROP POLICY IF EXISTS guest_read ON public."MealPlanDef";
DROP POLICY IF EXISTS public_read ON public."MealPlanDef";
DROP POLICY IF EXISTS member_insert ON public."MealPlanDef";
DROP POLICY IF EXISTS staff_insert ON public."MealPlanDef";
DROP POLICY IF EXISTS staff_update ON public."MealPlanDef";
DROP POLICY IF EXISTS staff_delete ON public."MealPlanDef";
REVOKE ALL ON public."MealPlanDef" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."MealPlanDef" TO ff_owner;
GRANT INSERT ON public."MealPlanDef" TO ff_owner;
GRANT UPDATE ON public."MealPlanDef" TO ff_owner;
GRANT DELETE ON public."MealPlanDef" TO ff_owner;
GRANT SELECT ON public."MealPlanDef" TO ff_manager;
GRANT SELECT ON public."MealPlanDef" TO ff_custom;
GRANT SELECT ON public."MealPlanDef" TO ff_guest;
CREATE POLICY staff_read ON public."MealPlanDef" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['pricing.read']::text[])));
CREATE POLICY guest_read ON public."MealPlanDef" FOR SELECT TO ff_guest
  USING ("isActive");
CREATE POLICY staff_insert ON public."MealPlanDef" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_update ON public."MealPlanDef" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_delete ON public."MealPlanDef" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));

-- ── AgeBand ─────────────────────────────────────────────────────
ALTER TABLE public."AgeBand" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."AgeBand";
DROP POLICY IF EXISTS guest_read ON public."AgeBand";
DROP POLICY IF EXISTS public_read ON public."AgeBand";
DROP POLICY IF EXISTS member_insert ON public."AgeBand";
DROP POLICY IF EXISTS staff_insert ON public."AgeBand";
DROP POLICY IF EXISTS staff_update ON public."AgeBand";
DROP POLICY IF EXISTS staff_delete ON public."AgeBand";
REVOKE ALL ON public."AgeBand" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."AgeBand" TO ff_owner;
GRANT INSERT ON public."AgeBand" TO ff_owner;
GRANT UPDATE ON public."AgeBand" TO ff_owner;
GRANT DELETE ON public."AgeBand" TO ff_owner;
GRANT SELECT ON public."AgeBand" TO ff_manager;
GRANT SELECT ON public."AgeBand" TO ff_custom;
CREATE POLICY staff_read ON public."AgeBand" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['pricing.read']::text[])));
CREATE POLICY staff_insert ON public."AgeBand" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_update ON public."AgeBand" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_delete ON public."AgeBand" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));

-- ── RatePlan ────────────────────────────────────────────────────
ALTER TABLE public."RatePlan" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."RatePlan";
DROP POLICY IF EXISTS guest_read ON public."RatePlan";
DROP POLICY IF EXISTS public_read ON public."RatePlan";
DROP POLICY IF EXISTS member_insert ON public."RatePlan";
DROP POLICY IF EXISTS staff_insert ON public."RatePlan";
DROP POLICY IF EXISTS staff_update ON public."RatePlan";
DROP POLICY IF EXISTS staff_delete ON public."RatePlan";
REVOKE ALL ON public."RatePlan" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."RatePlan" TO ff_owner;
GRANT INSERT ON public."RatePlan" TO ff_owner;
GRANT UPDATE ON public."RatePlan" TO ff_owner;
GRANT DELETE ON public."RatePlan" TO ff_owner;
GRANT SELECT ON public."RatePlan" TO ff_manager;
GRANT SELECT ON public."RatePlan" TO ff_custom;
CREATE POLICY staff_read ON public."RatePlan" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['pricing.read']::text[])));
CREATE POLICY staff_insert ON public."RatePlan" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_update ON public."RatePlan" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_delete ON public."RatePlan" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));

-- ── UnitRate ────────────────────────────────────────────────────
ALTER TABLE public."UnitRate" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."UnitRate";
DROP POLICY IF EXISTS guest_read ON public."UnitRate";
DROP POLICY IF EXISTS public_read ON public."UnitRate";
DROP POLICY IF EXISTS member_insert ON public."UnitRate";
DROP POLICY IF EXISTS staff_insert ON public."UnitRate";
DROP POLICY IF EXISTS staff_update ON public."UnitRate";
DROP POLICY IF EXISTS staff_delete ON public."UnitRate";
REVOKE ALL ON public."UnitRate" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."UnitRate" TO ff_owner;
GRANT INSERT ON public."UnitRate" TO ff_owner;
GRANT UPDATE ON public."UnitRate" TO ff_owner;
GRANT DELETE ON public."UnitRate" TO ff_owner;
GRANT SELECT ON public."UnitRate" TO ff_manager;
GRANT SELECT ON public."UnitRate" TO ff_custom;
CREATE POLICY staff_read ON public."UnitRate" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['pricing.read']::text[])));
CREATE POLICY staff_insert ON public."UnitRate" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_update ON public."UnitRate" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_delete ON public."UnitRate" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));

-- ── RateOverride ────────────────────────────────────────────────
ALTER TABLE public."RateOverride" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."RateOverride";
DROP POLICY IF EXISTS guest_read ON public."RateOverride";
DROP POLICY IF EXISTS public_read ON public."RateOverride";
DROP POLICY IF EXISTS member_insert ON public."RateOverride";
DROP POLICY IF EXISTS staff_insert ON public."RateOverride";
DROP POLICY IF EXISTS staff_update ON public."RateOverride";
DROP POLICY IF EXISTS staff_delete ON public."RateOverride";
REVOKE ALL ON public."RateOverride" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."RateOverride" TO ff_owner;
GRANT INSERT ON public."RateOverride" TO ff_owner;
GRANT UPDATE ON public."RateOverride" TO ff_owner;
GRANT DELETE ON public."RateOverride" TO ff_owner;
GRANT SELECT ON public."RateOverride" TO ff_manager;
GRANT SELECT ON public."RateOverride" TO ff_custom;
CREATE POLICY staff_read ON public."RateOverride" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['pricing.read']::text[])));
CREATE POLICY staff_insert ON public."RateOverride" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_update ON public."RateOverride" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_delete ON public."RateOverride" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));

-- ── Season ──────────────────────────────────────────────────────
ALTER TABLE public."Season" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Season";
DROP POLICY IF EXISTS guest_read ON public."Season";
DROP POLICY IF EXISTS public_read ON public."Season";
DROP POLICY IF EXISTS member_insert ON public."Season";
DROP POLICY IF EXISTS staff_insert ON public."Season";
DROP POLICY IF EXISTS staff_update ON public."Season";
DROP POLICY IF EXISTS staff_delete ON public."Season";
REVOKE ALL ON public."Season" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Season" TO ff_owner;
GRANT INSERT ON public."Season" TO ff_owner;
GRANT UPDATE ON public."Season" TO ff_owner;
GRANT DELETE ON public."Season" TO ff_owner;
GRANT SELECT ON public."Season" TO ff_manager;
GRANT SELECT ON public."Season" TO ff_custom;
CREATE POLICY staff_read ON public."Season" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['pricing.read']::text[])));
CREATE POLICY staff_insert ON public."Season" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_update ON public."Season" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_delete ON public."Season" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));

-- ── StayRule ────────────────────────────────────────────────────
ALTER TABLE public."StayRule" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."StayRule";
DROP POLICY IF EXISTS guest_read ON public."StayRule";
DROP POLICY IF EXISTS public_read ON public."StayRule";
DROP POLICY IF EXISTS member_insert ON public."StayRule";
DROP POLICY IF EXISTS staff_insert ON public."StayRule";
DROP POLICY IF EXISTS staff_update ON public."StayRule";
DROP POLICY IF EXISTS staff_delete ON public."StayRule";
REVOKE ALL ON public."StayRule" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."StayRule" TO ff_owner;
GRANT INSERT ON public."StayRule" TO ff_owner;
GRANT UPDATE ON public."StayRule" TO ff_owner;
GRANT DELETE ON public."StayRule" TO ff_owner;
GRANT SELECT ON public."StayRule" TO ff_manager;
GRANT SELECT ON public."StayRule" TO ff_custom;
CREATE POLICY staff_read ON public."StayRule" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['pricing.read']::text[])));
CREATE POLICY staff_insert ON public."StayRule" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_update ON public."StayRule" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_delete ON public."StayRule" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));

-- ── PricingRule ─────────────────────────────────────────────────
ALTER TABLE public."PricingRule" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."PricingRule";
DROP POLICY IF EXISTS guest_read ON public."PricingRule";
DROP POLICY IF EXISTS public_read ON public."PricingRule";
DROP POLICY IF EXISTS member_insert ON public."PricingRule";
DROP POLICY IF EXISTS staff_insert ON public."PricingRule";
DROP POLICY IF EXISTS staff_update ON public."PricingRule";
DROP POLICY IF EXISTS staff_delete ON public."PricingRule";
REVOKE ALL ON public."PricingRule" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."PricingRule" TO ff_owner;
GRANT INSERT ON public."PricingRule" TO ff_owner;
GRANT UPDATE ON public."PricingRule" TO ff_owner;
GRANT DELETE ON public."PricingRule" TO ff_owner;
GRANT SELECT ON public."PricingRule" TO ff_manager;
GRANT SELECT ON public."PricingRule" TO ff_custom;
CREATE POLICY staff_read ON public."PricingRule" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['pricing.read']::text[])));
CREATE POLICY staff_insert ON public."PricingRule" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_update ON public."PricingRule" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_delete ON public."PricingRule" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));

-- ── TaxProfile ──────────────────────────────────────────────────
ALTER TABLE public."TaxProfile" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."TaxProfile";
DROP POLICY IF EXISTS guest_read ON public."TaxProfile";
DROP POLICY IF EXISTS public_read ON public."TaxProfile";
DROP POLICY IF EXISTS member_insert ON public."TaxProfile";
DROP POLICY IF EXISTS staff_insert ON public."TaxProfile";
DROP POLICY IF EXISTS staff_update ON public."TaxProfile";
DROP POLICY IF EXISTS staff_delete ON public."TaxProfile";
REVOKE ALL ON public."TaxProfile" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."TaxProfile" TO ff_owner;
GRANT INSERT ON public."TaxProfile" TO ff_owner;
GRANT UPDATE ON public."TaxProfile" TO ff_owner;
GRANT DELETE ON public."TaxProfile" TO ff_owner;
GRANT SELECT ON public."TaxProfile" TO ff_manager;
GRANT SELECT ON public."TaxProfile" TO ff_custom;
CREATE POLICY staff_read ON public."TaxProfile" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['pricing.read']::text[])));
CREATE POLICY staff_insert ON public."TaxProfile" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_update ON public."TaxProfile" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_delete ON public."TaxProfile" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── TaxRule ─────────────────────────────────────────────────────
ALTER TABLE public."TaxRule" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."TaxRule";
DROP POLICY IF EXISTS guest_read ON public."TaxRule";
DROP POLICY IF EXISTS public_read ON public."TaxRule";
DROP POLICY IF EXISTS member_insert ON public."TaxRule";
DROP POLICY IF EXISTS staff_insert ON public."TaxRule";
DROP POLICY IF EXISTS staff_update ON public."TaxRule";
DROP POLICY IF EXISTS staff_delete ON public."TaxRule";
REVOKE ALL ON public."TaxRule" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."TaxRule" TO ff_owner;
GRANT INSERT ON public."TaxRule" TO ff_owner;
GRANT UPDATE ON public."TaxRule" TO ff_owner;
GRANT DELETE ON public."TaxRule" TO ff_owner;
GRANT SELECT ON public."TaxRule" TO ff_manager;
GRANT SELECT ON public."TaxRule" TO ff_custom;
CREATE POLICY staff_read ON public."TaxRule" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['pricing.read']::text[])));
CREATE POLICY staff_insert ON public."TaxRule" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_update ON public."TaxRule" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_delete ON public."TaxRule" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── AddOn ───────────────────────────────────────────────────────
ALTER TABLE public."AddOn" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."AddOn";
DROP POLICY IF EXISTS guest_read ON public."AddOn";
DROP POLICY IF EXISTS public_read ON public."AddOn";
DROP POLICY IF EXISTS member_insert ON public."AddOn";
DROP POLICY IF EXISTS staff_insert ON public."AddOn";
DROP POLICY IF EXISTS staff_update ON public."AddOn";
DROP POLICY IF EXISTS staff_delete ON public."AddOn";
REVOKE ALL ON public."AddOn" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."AddOn" TO ff_owner;
GRANT INSERT ON public."AddOn" TO ff_owner;
GRANT UPDATE ON public."AddOn" TO ff_owner;
GRANT DELETE ON public."AddOn" TO ff_owner;
GRANT SELECT ON public."AddOn" TO ff_manager;
GRANT SELECT ON public."AddOn" TO ff_custom;
GRANT SELECT ON public."AddOn" TO ff_guest;
GRANT SELECT ON public."AddOn" TO ff_anon;
CREATE POLICY staff_read ON public."AddOn" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['pricing.read']::text[])));
CREATE POLICY public_read ON public."AddOn" FOR SELECT TO ff_anon, ff_guest
  USING ("isActive" AND "sellOnline");
CREATE POLICY staff_insert ON public."AddOn" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_update ON public."AddOn" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_delete ON public."AddOn" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));

-- ── RoomReport ──────────────────────────────────────────────────
ALTER TABLE public."RoomReport" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."RoomReport";
DROP POLICY IF EXISTS guest_read ON public."RoomReport";
DROP POLICY IF EXISTS public_read ON public."RoomReport";
DROP POLICY IF EXISTS member_insert ON public."RoomReport";
DROP POLICY IF EXISTS staff_insert ON public."RoomReport";
DROP POLICY IF EXISTS staff_update ON public."RoomReport";
DROP POLICY IF EXISTS staff_delete ON public."RoomReport";
REVOKE ALL ON public."RoomReport" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."RoomReport" TO ff_owner;
GRANT INSERT ON public."RoomReport" TO ff_owner;
GRANT UPDATE ON public."RoomReport" TO ff_owner;
GRANT DELETE ON public."RoomReport" TO ff_owner;
GRANT SELECT ON public."RoomReport" TO ff_manager;
GRANT INSERT ON public."RoomReport" TO ff_manager;
GRANT UPDATE ON public."RoomReport" TO ff_manager;
GRANT DELETE ON public."RoomReport" TO ff_manager;
GRANT SELECT ON public."RoomReport" TO ff_custom;
GRANT INSERT ON public."RoomReport" TO ff_custom;
GRANT UPDATE ON public."RoomReport" TO ff_custom;
GRANT DELETE ON public."RoomReport" TO ff_custom;
GRANT SELECT ON public."RoomReport" TO ff_caretaker;
GRANT INSERT ON public."RoomReport" TO ff_caretaker;
GRANT UPDATE ON public."RoomReport" TO ff_caretaker;
GRANT DELETE ON public."RoomReport" TO ff_caretaker;
GRANT SELECT ON public."RoomReport" TO ff_kitchen;
CREATE POLICY staff_read ON public."RoomReport" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['booking.checkin', 'task.read', 'maintenance.read']::text[])));
CREATE POLICY staff_insert ON public."RoomReport" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.checkin', 'maintenance.manage']::text[]));
CREATE POLICY staff_update ON public."RoomReport" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.checkin', 'maintenance.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.checkin', 'maintenance.manage']::text[]));
CREATE POLICY staff_delete ON public."RoomReport" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.checkin', 'maintenance.manage']::text[]));

-- ── PageSection ─────────────────────────────────────────────────
ALTER TABLE public."PageSection" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."PageSection";
DROP POLICY IF EXISTS guest_read ON public."PageSection";
DROP POLICY IF EXISTS public_read ON public."PageSection";
DROP POLICY IF EXISTS member_insert ON public."PageSection";
DROP POLICY IF EXISTS staff_insert ON public."PageSection";
DROP POLICY IF EXISTS staff_update ON public."PageSection";
DROP POLICY IF EXISTS staff_delete ON public."PageSection";
REVOKE ALL ON public."PageSection" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."PageSection" TO ff_owner;
GRANT INSERT ON public."PageSection" TO ff_owner;
GRANT UPDATE ON public."PageSection" TO ff_owner;
GRANT DELETE ON public."PageSection" TO ff_owner;
GRANT SELECT ON public."PageSection" TO ff_manager;
GRANT SELECT ON public."PageSection" TO ff_custom;
GRANT SELECT ON public."PageSection" TO ff_caretaker;
GRANT SELECT ON public."PageSection" TO ff_kitchen;
GRANT SELECT ON public."PageSection" TO ff_guest;
GRANT SELECT ON public."PageSection" TO ff_anon;
CREATE POLICY staff_read ON public."PageSection" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['property.read']::text[])));
CREATE POLICY public_read ON public."PageSection" FOR SELECT TO ff_anon, ff_guest
  USING ("isPublished");
CREATE POLICY staff_insert ON public."PageSection" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]));
CREATE POLICY staff_update ON public."PageSection" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]));
CREATE POLICY staff_delete ON public."PageSection" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]));

-- ── ContentItem ─────────────────────────────────────────────────
ALTER TABLE public."ContentItem" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ContentItem";
DROP POLICY IF EXISTS guest_read ON public."ContentItem";
DROP POLICY IF EXISTS public_read ON public."ContentItem";
DROP POLICY IF EXISTS member_insert ON public."ContentItem";
DROP POLICY IF EXISTS staff_insert ON public."ContentItem";
DROP POLICY IF EXISTS staff_update ON public."ContentItem";
DROP POLICY IF EXISTS staff_delete ON public."ContentItem";
REVOKE ALL ON public."ContentItem" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ContentItem" TO ff_owner;
GRANT INSERT ON public."ContentItem" TO ff_owner;
GRANT UPDATE ON public."ContentItem" TO ff_owner;
GRANT DELETE ON public."ContentItem" TO ff_owner;
GRANT SELECT ON public."ContentItem" TO ff_manager;
GRANT SELECT ON public."ContentItem" TO ff_custom;
GRANT SELECT ON public."ContentItem" TO ff_caretaker;
GRANT SELECT ON public."ContentItem" TO ff_kitchen;
GRANT SELECT ON public."ContentItem" TO ff_guest;
GRANT SELECT ON public."ContentItem" TO ff_anon;
CREATE POLICY staff_read ON public."ContentItem" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['property.read']::text[])));
CREATE POLICY public_read ON public."ContentItem" FOR SELECT TO ff_anon, ff_guest
  USING ("isPublished");
CREATE POLICY staff_insert ON public."ContentItem" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]));
CREATE POLICY staff_update ON public."ContentItem" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]));
CREATE POLICY staff_delete ON public."ContentItem" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]));

-- ── SiteSettings ────────────────────────────────────────────────
ALTER TABLE public."SiteSettings" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."SiteSettings";
DROP POLICY IF EXISTS guest_read ON public."SiteSettings";
DROP POLICY IF EXISTS public_read ON public."SiteSettings";
DROP POLICY IF EXISTS member_insert ON public."SiteSettings";
DROP POLICY IF EXISTS staff_insert ON public."SiteSettings";
DROP POLICY IF EXISTS staff_update ON public."SiteSettings";
DROP POLICY IF EXISTS staff_delete ON public."SiteSettings";
REVOKE ALL ON public."SiteSettings" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."SiteSettings" TO ff_owner;
GRANT INSERT ON public."SiteSettings" TO ff_owner;
GRANT UPDATE ON public."SiteSettings" TO ff_owner;
GRANT DELETE ON public."SiteSettings" TO ff_owner;
GRANT SELECT ON public."SiteSettings" TO ff_manager;
GRANT SELECT ON public."SiteSettings" TO ff_custom;
GRANT SELECT ON public."SiteSettings" TO ff_caretaker;
GRANT SELECT ON public."SiteSettings" TO ff_kitchen;
GRANT SELECT ON public."SiteSettings" TO ff_guest;
GRANT SELECT ON public."SiteSettings" TO ff_anon;
CREATE POLICY staff_read ON public."SiteSettings" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['property.read']::text[])));
CREATE POLICY public_read ON public."SiteSettings" FOR SELECT TO ff_anon, ff_guest
  USING (true);
CREATE POLICY staff_insert ON public."SiteSettings" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]));
CREATE POLICY staff_update ON public."SiteSettings" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]));
CREATE POLICY staff_delete ON public."SiteSettings" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['content.manage']::text[]));

-- ── Coupon ──────────────────────────────────────────────────────
ALTER TABLE public."Coupon" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Coupon";
DROP POLICY IF EXISTS guest_read ON public."Coupon";
DROP POLICY IF EXISTS public_read ON public."Coupon";
DROP POLICY IF EXISTS member_insert ON public."Coupon";
DROP POLICY IF EXISTS staff_insert ON public."Coupon";
DROP POLICY IF EXISTS staff_update ON public."Coupon";
DROP POLICY IF EXISTS staff_delete ON public."Coupon";
REVOKE ALL ON public."Coupon" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Coupon" TO ff_owner;
GRANT INSERT ON public."Coupon" TO ff_owner;
GRANT UPDATE ON public."Coupon" TO ff_owner;
GRANT DELETE ON public."Coupon" TO ff_owner;
GRANT SELECT ON public."Coupon" TO ff_manager;
GRANT SELECT ON public."Coupon" TO ff_custom;
CREATE POLICY staff_read ON public."Coupon" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['pricing.read']::text[])));
CREATE POLICY staff_insert ON public."Coupon" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_update ON public."Coupon" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));
CREATE POLICY staff_delete ON public."Coupon" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['pricing.manage']::text[]));

-- ── CouponRedemption ────────────────────────────────────────────
ALTER TABLE public."CouponRedemption" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."CouponRedemption";
DROP POLICY IF EXISTS guest_read ON public."CouponRedemption";
DROP POLICY IF EXISTS public_read ON public."CouponRedemption";
DROP POLICY IF EXISTS member_insert ON public."CouponRedemption";
DROP POLICY IF EXISTS staff_insert ON public."CouponRedemption";
DROP POLICY IF EXISTS staff_update ON public."CouponRedemption";
DROP POLICY IF EXISTS staff_delete ON public."CouponRedemption";
REVOKE ALL ON public."CouponRedemption" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."CouponRedemption" TO ff_owner;
GRANT INSERT ON public."CouponRedemption" TO ff_owner;
GRANT UPDATE ON public."CouponRedemption" TO ff_owner;
GRANT DELETE ON public."CouponRedemption" TO ff_owner;
GRANT SELECT ON public."CouponRedemption" TO ff_manager;
GRANT INSERT ON public."CouponRedemption" TO ff_manager;
GRANT UPDATE ON public."CouponRedemption" TO ff_manager;
GRANT DELETE ON public."CouponRedemption" TO ff_manager;
GRANT SELECT ON public."CouponRedemption" TO ff_custom;
GRANT INSERT ON public."CouponRedemption" TO ff_custom;
GRANT UPDATE ON public."CouponRedemption" TO ff_custom;
GRANT DELETE ON public."CouponRedemption" TO ff_custom;
GRANT SELECT ON public."CouponRedemption" TO ff_caretaker;
CREATE POLICY staff_read ON public."CouponRedemption" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['folio.read']::text[])));
CREATE POLICY staff_insert ON public."CouponRedemption" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]));
CREATE POLICY staff_update ON public."CouponRedemption" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]));
CREATE POLICY staff_delete ON public."CouponRedemption" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]));

-- ── Quote ───────────────────────────────────────────────────────
ALTER TABLE public."Quote" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Quote";
DROP POLICY IF EXISTS guest_read ON public."Quote";
DROP POLICY IF EXISTS public_read ON public."Quote";
DROP POLICY IF EXISTS member_insert ON public."Quote";
DROP POLICY IF EXISTS staff_insert ON public."Quote";
DROP POLICY IF EXISTS staff_update ON public."Quote";
DROP POLICY IF EXISTS staff_delete ON public."Quote";
REVOKE ALL ON public."Quote" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Quote" TO ff_owner;
GRANT INSERT ON public."Quote" TO ff_owner;
GRANT UPDATE ON public."Quote" TO ff_owner;
GRANT DELETE ON public."Quote" TO ff_owner;
GRANT SELECT ON public."Quote" TO ff_manager;
GRANT INSERT ON public."Quote" TO ff_manager;
GRANT UPDATE ON public."Quote" TO ff_manager;
GRANT DELETE ON public."Quote" TO ff_manager;
GRANT SELECT ON public."Quote" TO ff_custom;
GRANT INSERT ON public."Quote" TO ff_custom;
GRANT UPDATE ON public."Quote" TO ff_custom;
GRANT DELETE ON public."Quote" TO ff_custom;
GRANT SELECT ON public."Quote" TO ff_caretaker;
CREATE POLICY staff_read ON public."Quote" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['folio.read']::text[])));
CREATE POLICY staff_insert ON public."Quote" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]));
CREATE POLICY staff_update ON public."Quote" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]));
CREATE POLICY staff_delete ON public."Quote" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]));

-- ── QuoteLine ───────────────────────────────────────────────────
ALTER TABLE public."QuoteLine" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."QuoteLine";
DROP POLICY IF EXISTS guest_read ON public."QuoteLine";
DROP POLICY IF EXISTS public_read ON public."QuoteLine";
DROP POLICY IF EXISTS member_insert ON public."QuoteLine";
DROP POLICY IF EXISTS staff_insert ON public."QuoteLine";
DROP POLICY IF EXISTS staff_update ON public."QuoteLine";
DROP POLICY IF EXISTS staff_delete ON public."QuoteLine";
REVOKE ALL ON public."QuoteLine" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."QuoteLine" TO ff_owner;
GRANT INSERT ON public."QuoteLine" TO ff_owner;
GRANT UPDATE ON public."QuoteLine" TO ff_owner;
GRANT DELETE ON public."QuoteLine" TO ff_owner;
GRANT SELECT ON public."QuoteLine" TO ff_manager;
GRANT INSERT ON public."QuoteLine" TO ff_manager;
GRANT UPDATE ON public."QuoteLine" TO ff_manager;
GRANT DELETE ON public."QuoteLine" TO ff_manager;
GRANT SELECT ON public."QuoteLine" TO ff_custom;
GRANT INSERT ON public."QuoteLine" TO ff_custom;
GRANT UPDATE ON public."QuoteLine" TO ff_custom;
GRANT DELETE ON public."QuoteLine" TO ff_custom;
GRANT SELECT ON public."QuoteLine" TO ff_caretaker;
CREATE POLICY staff_read ON public."QuoteLine" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['folio.read']::text[])));
CREATE POLICY staff_insert ON public."QuoteLine" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]));
CREATE POLICY staff_update ON public."QuoteLine" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]));
CREATE POLICY staff_delete ON public."QuoteLine" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]));

-- ── Contact ─────────────────────────────────────────────────────
ALTER TABLE public."Contact" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Contact";
DROP POLICY IF EXISTS guest_read ON public."Contact";
DROP POLICY IF EXISTS public_read ON public."Contact";
DROP POLICY IF EXISTS member_insert ON public."Contact";
DROP POLICY IF EXISTS staff_insert ON public."Contact";
DROP POLICY IF EXISTS staff_update ON public."Contact";
DROP POLICY IF EXISTS staff_delete ON public."Contact";
REVOKE ALL ON public."Contact" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Contact" TO ff_owner;
GRANT INSERT ON public."Contact" TO ff_owner;
GRANT UPDATE ON public."Contact" TO ff_owner;
GRANT DELETE ON public."Contact" TO ff_owner;
GRANT SELECT ON public."Contact" TO ff_manager;
GRANT INSERT ON public."Contact" TO ff_manager;
GRANT UPDATE ON public."Contact" TO ff_manager;
GRANT DELETE ON public."Contact" TO ff_manager;
GRANT SELECT ON public."Contact" TO ff_custom;
GRANT INSERT ON public."Contact" TO ff_custom;
GRANT UPDATE ON public."Contact" TO ff_custom;
GRANT DELETE ON public."Contact" TO ff_custom;
GRANT SELECT ON public."Contact" TO ff_caretaker;
GRANT SELECT ON public."Contact" TO ff_guest;
CREATE POLICY staff_read ON public."Contact" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['crm.read']::text[]) OR (app.has_perm("organizationId", 'crm.arrivals') AND "id" IN (SELECT app.arrival_contact_ids("organizationId")))));
CREATE POLICY guest_read ON public."Contact" FOR SELECT TO ff_guest
  USING ("authUserId" = app.uid());
CREATE POLICY staff_insert ON public."Contact" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));
CREATE POLICY staff_update ON public."Contact" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));
CREATE POLICY staff_delete ON public."Contact" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));

-- ── ContactConsent ──────────────────────────────────────────────
ALTER TABLE public."ContactConsent" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ContactConsent";
DROP POLICY IF EXISTS guest_read ON public."ContactConsent";
DROP POLICY IF EXISTS public_read ON public."ContactConsent";
DROP POLICY IF EXISTS member_insert ON public."ContactConsent";
DROP POLICY IF EXISTS staff_insert ON public."ContactConsent";
DROP POLICY IF EXISTS staff_update ON public."ContactConsent";
DROP POLICY IF EXISTS staff_delete ON public."ContactConsent";
REVOKE ALL ON public."ContactConsent" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ContactConsent" TO ff_owner;
GRANT INSERT ON public."ContactConsent" TO ff_owner;
GRANT UPDATE ON public."ContactConsent" TO ff_owner;
GRANT DELETE ON public."ContactConsent" TO ff_owner;
GRANT SELECT ON public."ContactConsent" TO ff_manager;
GRANT INSERT ON public."ContactConsent" TO ff_manager;
GRANT UPDATE ON public."ContactConsent" TO ff_manager;
GRANT DELETE ON public."ContactConsent" TO ff_manager;
GRANT SELECT ON public."ContactConsent" TO ff_custom;
GRANT INSERT ON public."ContactConsent" TO ff_custom;
GRANT UPDATE ON public."ContactConsent" TO ff_custom;
GRANT DELETE ON public."ContactConsent" TO ff_custom;
CREATE POLICY staff_read ON public."ContactConsent" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['crm.read']::text[])));
CREATE POLICY staff_insert ON public."ContactConsent" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));
CREATE POLICY staff_update ON public."ContactConsent" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));
CREATE POLICY staff_delete ON public."ContactConsent" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));

-- ── ContactNote ─────────────────────────────────────────────────
ALTER TABLE public."ContactNote" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ContactNote";
DROP POLICY IF EXISTS guest_read ON public."ContactNote";
DROP POLICY IF EXISTS public_read ON public."ContactNote";
DROP POLICY IF EXISTS member_insert ON public."ContactNote";
DROP POLICY IF EXISTS staff_insert ON public."ContactNote";
DROP POLICY IF EXISTS staff_update ON public."ContactNote";
DROP POLICY IF EXISTS staff_delete ON public."ContactNote";
REVOKE ALL ON public."ContactNote" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ContactNote" TO ff_owner;
GRANT INSERT ON public."ContactNote" TO ff_owner;
GRANT UPDATE ON public."ContactNote" TO ff_owner;
GRANT DELETE ON public."ContactNote" TO ff_owner;
GRANT SELECT ON public."ContactNote" TO ff_manager;
GRANT INSERT ON public."ContactNote" TO ff_manager;
GRANT UPDATE ON public."ContactNote" TO ff_manager;
GRANT DELETE ON public."ContactNote" TO ff_manager;
GRANT SELECT ON public."ContactNote" TO ff_custom;
GRANT INSERT ON public."ContactNote" TO ff_custom;
GRANT UPDATE ON public."ContactNote" TO ff_custom;
GRANT DELETE ON public."ContactNote" TO ff_custom;
CREATE POLICY staff_read ON public."ContactNote" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['crm.read']::text[])));
CREATE POLICY staff_insert ON public."ContactNote" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));
CREATE POLICY staff_update ON public."ContactNote" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));
CREATE POLICY staff_delete ON public."ContactNote" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));

-- ── Enquiry ─────────────────────────────────────────────────────
ALTER TABLE public."Enquiry" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Enquiry";
DROP POLICY IF EXISTS guest_read ON public."Enquiry";
DROP POLICY IF EXISTS public_read ON public."Enquiry";
DROP POLICY IF EXISTS member_insert ON public."Enquiry";
DROP POLICY IF EXISTS staff_insert ON public."Enquiry";
DROP POLICY IF EXISTS staff_update ON public."Enquiry";
DROP POLICY IF EXISTS staff_delete ON public."Enquiry";
REVOKE ALL ON public."Enquiry" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Enquiry" TO ff_owner;
GRANT INSERT ON public."Enquiry" TO ff_owner;
GRANT UPDATE ON public."Enquiry" TO ff_owner;
GRANT DELETE ON public."Enquiry" TO ff_owner;
GRANT SELECT ON public."Enquiry" TO ff_manager;
GRANT INSERT ON public."Enquiry" TO ff_manager;
GRANT UPDATE ON public."Enquiry" TO ff_manager;
GRANT DELETE ON public."Enquiry" TO ff_manager;
GRANT SELECT ON public."Enquiry" TO ff_custom;
GRANT INSERT ON public."Enquiry" TO ff_custom;
GRANT UPDATE ON public."Enquiry" TO ff_custom;
GRANT DELETE ON public."Enquiry" TO ff_custom;
CREATE POLICY staff_read ON public."Enquiry" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['crm.read']::text[])));
CREATE POLICY staff_insert ON public."Enquiry" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));
CREATE POLICY staff_update ON public."Enquiry" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));
CREATE POLICY staff_delete ON public."Enquiry" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));

-- ── EnquiryDate ─────────────────────────────────────────────────
ALTER TABLE public."EnquiryDate" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."EnquiryDate";
DROP POLICY IF EXISTS guest_read ON public."EnquiryDate";
DROP POLICY IF EXISTS public_read ON public."EnquiryDate";
DROP POLICY IF EXISTS member_insert ON public."EnquiryDate";
DROP POLICY IF EXISTS staff_insert ON public."EnquiryDate";
DROP POLICY IF EXISTS staff_update ON public."EnquiryDate";
DROP POLICY IF EXISTS staff_delete ON public."EnquiryDate";
REVOKE ALL ON public."EnquiryDate" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."EnquiryDate" TO ff_owner;
GRANT INSERT ON public."EnquiryDate" TO ff_owner;
GRANT UPDATE ON public."EnquiryDate" TO ff_owner;
GRANT DELETE ON public."EnquiryDate" TO ff_owner;
GRANT SELECT ON public."EnquiryDate" TO ff_manager;
GRANT INSERT ON public."EnquiryDate" TO ff_manager;
GRANT UPDATE ON public."EnquiryDate" TO ff_manager;
GRANT DELETE ON public."EnquiryDate" TO ff_manager;
GRANT SELECT ON public."EnquiryDate" TO ff_custom;
GRANT INSERT ON public."EnquiryDate" TO ff_custom;
GRANT UPDATE ON public."EnquiryDate" TO ff_custom;
GRANT DELETE ON public."EnquiryDate" TO ff_custom;
CREATE POLICY staff_read ON public."EnquiryDate" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['crm.read']::text[])));
CREATE POLICY staff_insert ON public."EnquiryDate" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));
CREATE POLICY staff_update ON public."EnquiryDate" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));
CREATE POLICY staff_delete ON public."EnquiryDate" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));

-- ── Message ─────────────────────────────────────────────────────
ALTER TABLE public."Message" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Message";
DROP POLICY IF EXISTS guest_read ON public."Message";
DROP POLICY IF EXISTS public_read ON public."Message";
DROP POLICY IF EXISTS member_insert ON public."Message";
DROP POLICY IF EXISTS staff_insert ON public."Message";
DROP POLICY IF EXISTS staff_update ON public."Message";
DROP POLICY IF EXISTS staff_delete ON public."Message";
REVOKE ALL ON public."Message" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Message" TO ff_owner;
GRANT INSERT ON public."Message" TO ff_owner;
GRANT UPDATE ON public."Message" TO ff_owner;
GRANT DELETE ON public."Message" TO ff_owner;
GRANT SELECT ON public."Message" TO ff_manager;
GRANT INSERT ON public."Message" TO ff_manager;
GRANT UPDATE ON public."Message" TO ff_manager;
GRANT DELETE ON public."Message" TO ff_manager;
GRANT SELECT ON public."Message" TO ff_custom;
GRANT INSERT ON public."Message" TO ff_custom;
GRANT UPDATE ON public."Message" TO ff_custom;
GRANT DELETE ON public."Message" TO ff_custom;
GRANT SELECT ON public."Message" TO ff_guest;
CREATE POLICY staff_read ON public."Message" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['crm.read']::text[])));
CREATE POLICY guest_read ON public."Message" FOR SELECT TO ff_guest
  USING ("contactId" IN (SELECT app.guest_contact_ids()));
CREATE POLICY staff_insert ON public."Message" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));
CREATE POLICY staff_update ON public."Message" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));
CREATE POLICY staff_delete ON public."Message" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));

-- ── ImportBatch ─────────────────────────────────────────────────
ALTER TABLE public."ImportBatch" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ImportBatch";
DROP POLICY IF EXISTS guest_read ON public."ImportBatch";
DROP POLICY IF EXISTS public_read ON public."ImportBatch";
DROP POLICY IF EXISTS member_insert ON public."ImportBatch";
DROP POLICY IF EXISTS staff_insert ON public."ImportBatch";
DROP POLICY IF EXISTS staff_update ON public."ImportBatch";
DROP POLICY IF EXISTS staff_delete ON public."ImportBatch";
REVOKE ALL ON public."ImportBatch" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ImportBatch" TO ff_owner;
GRANT INSERT ON public."ImportBatch" TO ff_owner;
GRANT UPDATE ON public."ImportBatch" TO ff_owner;
GRANT DELETE ON public."ImportBatch" TO ff_owner;
CREATE POLICY staff_read ON public."ImportBatch" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['import.manage']::text[])));
CREATE POLICY staff_insert ON public."ImportBatch" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['import.manage']::text[]));
CREATE POLICY staff_update ON public."ImportBatch" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['import.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['import.manage']::text[]));
CREATE POLICY staff_delete ON public."ImportBatch" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['import.manage']::text[]));

-- ── ImportRow ───────────────────────────────────────────────────
ALTER TABLE public."ImportRow" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ImportRow";
DROP POLICY IF EXISTS guest_read ON public."ImportRow";
DROP POLICY IF EXISTS public_read ON public."ImportRow";
DROP POLICY IF EXISTS member_insert ON public."ImportRow";
DROP POLICY IF EXISTS staff_insert ON public."ImportRow";
DROP POLICY IF EXISTS staff_update ON public."ImportRow";
DROP POLICY IF EXISTS staff_delete ON public."ImportRow";
REVOKE ALL ON public."ImportRow" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ImportRow" TO ff_owner;
GRANT INSERT ON public."ImportRow" TO ff_owner;
GRANT UPDATE ON public."ImportRow" TO ff_owner;
GRANT DELETE ON public."ImportRow" TO ff_owner;
CREATE POLICY staff_read ON public."ImportRow" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['import.manage']::text[])));
CREATE POLICY staff_insert ON public."ImportRow" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['import.manage']::text[]));
CREATE POLICY staff_update ON public."ImportRow" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['import.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['import.manage']::text[]));
CREATE POLICY staff_delete ON public."ImportRow" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['import.manage']::text[]));

-- ── DataRequest ─────────────────────────────────────────────────
ALTER TABLE public."DataRequest" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."DataRequest";
DROP POLICY IF EXISTS guest_read ON public."DataRequest";
DROP POLICY IF EXISTS public_read ON public."DataRequest";
DROP POLICY IF EXISTS member_insert ON public."DataRequest";
DROP POLICY IF EXISTS staff_insert ON public."DataRequest";
DROP POLICY IF EXISTS staff_update ON public."DataRequest";
DROP POLICY IF EXISTS staff_delete ON public."DataRequest";
REVOKE ALL ON public."DataRequest" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."DataRequest" TO ff_owner;
GRANT INSERT ON public."DataRequest" TO ff_owner;
GRANT UPDATE ON public."DataRequest" TO ff_owner;
GRANT DELETE ON public."DataRequest" TO ff_owner;
GRANT SELECT ON public."DataRequest" TO ff_manager;
GRANT INSERT ON public."DataRequest" TO ff_manager;
GRANT UPDATE ON public."DataRequest" TO ff_manager;
GRANT DELETE ON public."DataRequest" TO ff_manager;
GRANT SELECT ON public."DataRequest" TO ff_custom;
GRANT INSERT ON public."DataRequest" TO ff_custom;
GRANT UPDATE ON public."DataRequest" TO ff_custom;
GRANT DELETE ON public."DataRequest" TO ff_custom;
CREATE POLICY staff_read ON public."DataRequest" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['crm.manage']::text[])));
CREATE POLICY staff_insert ON public."DataRequest" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));
CREATE POLICY staff_update ON public."DataRequest" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));
CREATE POLICY staff_delete ON public."DataRequest" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['crm.manage']::text[]));

-- ── Booking ─────────────────────────────────────────────────────
ALTER TABLE public."Booking" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Booking";
DROP POLICY IF EXISTS guest_read ON public."Booking";
DROP POLICY IF EXISTS public_read ON public."Booking";
DROP POLICY IF EXISTS member_insert ON public."Booking";
DROP POLICY IF EXISTS staff_insert ON public."Booking";
DROP POLICY IF EXISTS staff_update ON public."Booking";
DROP POLICY IF EXISTS staff_delete ON public."Booking";
REVOKE ALL ON public."Booking" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Booking" TO ff_owner;
GRANT INSERT ON public."Booking" TO ff_owner;
GRANT UPDATE ON public."Booking" TO ff_owner;
GRANT DELETE ON public."Booking" TO ff_owner;
GRANT SELECT ON public."Booking" TO ff_manager;
GRANT INSERT ON public."Booking" TO ff_manager;
GRANT UPDATE ON public."Booking" TO ff_manager;
GRANT DELETE ON public."Booking" TO ff_manager;
GRANT SELECT ON public."Booking" TO ff_custom;
GRANT INSERT ON public."Booking" TO ff_custom;
GRANT UPDATE ON public."Booking" TO ff_custom;
GRANT DELETE ON public."Booking" TO ff_custom;
GRANT SELECT ON public."Booking" TO ff_caretaker;
GRANT INSERT ON public."Booking" TO ff_caretaker;
GRANT UPDATE ON public."Booking" TO ff_caretaker;
GRANT DELETE ON public."Booking" TO ff_caretaker;
GRANT SELECT ("id", "organizationId", "propertyId", "code", "contactId", "enquiryId", "quoteId", "kind", "status", "paymentState", "source", "channel", "channelRef", "startAt", "endAt", "checkInDate", "checkOutDate", "adults", "childAges", "holdExpiresAt", "holdReason", "policySnapshot", "taxProfileId", "arrivalEta", "specialRequests", "occasion", "billingName", "billingGstin", "billingAddress", "vehicleNumbers", "preArrivalSubmittedAt", "policyAcceptedAt", "paymentPlan", "importBatchId", "originalRef", "importedHistory", "confirmedAt", "checkedInAt", "checkedOutAt", "actualDepartureAt", "closedAt", "cancelledAt", "cancelReason", "noShowAt", "checkInDetails", "checkOutDetails", "createdByMembershipId", "version", "attribution", "createdAt", "updatedAt") ON public."Booking" TO ff_kitchen;
GRANT SELECT ON public."Booking" TO ff_guest;
CREATE POLICY staff_read ON public."Booking" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['booking.read']::text[])));
CREATE POLICY guest_read ON public."Booking" FOR SELECT TO ff_guest
  USING ("contactId" IN (SELECT app.guest_contact_ids()));
CREATE POLICY staff_insert ON public."Booking" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'booking.checkin']::text[]));
CREATE POLICY staff_update ON public."Booking" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'booking.checkin']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'booking.checkin']::text[]));
CREATE POLICY staff_delete ON public."Booking" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'booking.checkin']::text[]));

-- ── BookingUnit ─────────────────────────────────────────────────
ALTER TABLE public."BookingUnit" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."BookingUnit";
DROP POLICY IF EXISTS guest_read ON public."BookingUnit";
DROP POLICY IF EXISTS public_read ON public."BookingUnit";
DROP POLICY IF EXISTS member_insert ON public."BookingUnit";
DROP POLICY IF EXISTS staff_insert ON public."BookingUnit";
DROP POLICY IF EXISTS staff_update ON public."BookingUnit";
DROP POLICY IF EXISTS staff_delete ON public."BookingUnit";
REVOKE ALL ON public."BookingUnit" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."BookingUnit" TO ff_owner;
GRANT INSERT ON public."BookingUnit" TO ff_owner;
GRANT UPDATE ON public."BookingUnit" TO ff_owner;
GRANT DELETE ON public."BookingUnit" TO ff_owner;
GRANT SELECT ON public."BookingUnit" TO ff_manager;
GRANT INSERT ON public."BookingUnit" TO ff_manager;
GRANT UPDATE ON public."BookingUnit" TO ff_manager;
GRANT DELETE ON public."BookingUnit" TO ff_manager;
GRANT SELECT ON public."BookingUnit" TO ff_custom;
GRANT INSERT ON public."BookingUnit" TO ff_custom;
GRANT UPDATE ON public."BookingUnit" TO ff_custom;
GRANT DELETE ON public."BookingUnit" TO ff_custom;
GRANT SELECT ON public."BookingUnit" TO ff_caretaker;
GRANT SELECT ON public."BookingUnit" TO ff_kitchen;
GRANT SELECT ON public."BookingUnit" TO ff_guest;
CREATE POLICY staff_read ON public."BookingUnit" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['booking.read']::text[])));
CREATE POLICY guest_read ON public."BookingUnit" FOR SELECT TO ff_guest
  USING ("bookingId" IN (SELECT app.guest_booking_ids()));
CREATE POLICY staff_insert ON public."BookingUnit" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]));
CREATE POLICY staff_update ON public."BookingUnit" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]));
CREATE POLICY staff_delete ON public."BookingUnit" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]));

-- ── BookingGuest ────────────────────────────────────────────────
ALTER TABLE public."BookingGuest" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."BookingGuest";
DROP POLICY IF EXISTS guest_read ON public."BookingGuest";
DROP POLICY IF EXISTS public_read ON public."BookingGuest";
DROP POLICY IF EXISTS member_insert ON public."BookingGuest";
DROP POLICY IF EXISTS staff_insert ON public."BookingGuest";
DROP POLICY IF EXISTS staff_update ON public."BookingGuest";
DROP POLICY IF EXISTS staff_delete ON public."BookingGuest";
REVOKE ALL ON public."BookingGuest" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."BookingGuest" TO ff_owner;
GRANT INSERT ON public."BookingGuest" TO ff_owner;
GRANT UPDATE ON public."BookingGuest" TO ff_owner;
GRANT DELETE ON public."BookingGuest" TO ff_owner;
GRANT SELECT ON public."BookingGuest" TO ff_manager;
GRANT INSERT ON public."BookingGuest" TO ff_manager;
GRANT UPDATE ON public."BookingGuest" TO ff_manager;
GRANT DELETE ON public."BookingGuest" TO ff_manager;
GRANT SELECT ON public."BookingGuest" TO ff_custom;
GRANT INSERT ON public."BookingGuest" TO ff_custom;
GRANT UPDATE ON public."BookingGuest" TO ff_custom;
GRANT DELETE ON public."BookingGuest" TO ff_custom;
GRANT SELECT ON public."BookingGuest" TO ff_caretaker;
GRANT INSERT ON public."BookingGuest" TO ff_caretaker;
GRANT UPDATE ON public."BookingGuest" TO ff_caretaker;
GRANT DELETE ON public."BookingGuest" TO ff_caretaker;
GRANT SELECT ON public."BookingGuest" TO ff_kitchen;
GRANT SELECT ON public."BookingGuest" TO ff_guest;
CREATE POLICY staff_read ON public."BookingGuest" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['booking.read']::text[])));
CREATE POLICY guest_read ON public."BookingGuest" FOR SELECT TO ff_guest
  USING ("bookingId" IN (SELECT app.guest_booking_ids()));
CREATE POLICY staff_insert ON public."BookingGuest" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'booking.checkin']::text[]));
CREATE POLICY staff_update ON public."BookingGuest" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'booking.checkin']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'booking.checkin']::text[]));
CREATE POLICY staff_delete ON public."BookingGuest" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'booking.checkin']::text[]));

-- ── GuestIdDocument ─────────────────────────────────────────────
ALTER TABLE public."GuestIdDocument" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."GuestIdDocument";
DROP POLICY IF EXISTS guest_read ON public."GuestIdDocument";
DROP POLICY IF EXISTS public_read ON public."GuestIdDocument";
DROP POLICY IF EXISTS member_insert ON public."GuestIdDocument";
DROP POLICY IF EXISTS staff_insert ON public."GuestIdDocument";
DROP POLICY IF EXISTS staff_update ON public."GuestIdDocument";
DROP POLICY IF EXISTS staff_delete ON public."GuestIdDocument";
REVOKE ALL ON public."GuestIdDocument" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."GuestIdDocument" TO ff_owner;
GRANT INSERT ON public."GuestIdDocument" TO ff_owner;
GRANT UPDATE ON public."GuestIdDocument" TO ff_owner;
GRANT DELETE ON public."GuestIdDocument" TO ff_owner;
GRANT SELECT ON public."GuestIdDocument" TO ff_manager;
GRANT INSERT ON public."GuestIdDocument" TO ff_manager;
GRANT UPDATE ON public."GuestIdDocument" TO ff_manager;
GRANT DELETE ON public."GuestIdDocument" TO ff_manager;
GRANT SELECT ON public."GuestIdDocument" TO ff_custom;
GRANT INSERT ON public."GuestIdDocument" TO ff_custom;
GRANT UPDATE ON public."GuestIdDocument" TO ff_custom;
GRANT DELETE ON public."GuestIdDocument" TO ff_custom;
GRANT SELECT ON public."GuestIdDocument" TO ff_caretaker;
GRANT INSERT ON public."GuestIdDocument" TO ff_caretaker;
GRANT UPDATE ON public."GuestIdDocument" TO ff_caretaker;
GRANT DELETE ON public."GuestIdDocument" TO ff_caretaker;
GRANT SELECT ON public."GuestIdDocument" TO ff_guest;
CREATE POLICY staff_read ON public."GuestIdDocument" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['guestid.read']::text[])));
CREATE POLICY guest_read ON public."GuestIdDocument" FOR SELECT TO ff_guest
  USING ("bookingGuestId" IN (SELECT bg."id" FROM "BookingGuest" bg WHERE bg."bookingId" IN (SELECT app.guest_booking_ids())));
CREATE POLICY staff_insert ON public."GuestIdDocument" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.checkin']::text[]));
CREATE POLICY staff_update ON public."GuestIdDocument" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.checkin']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.checkin']::text[]));
CREATE POLICY staff_delete ON public."GuestIdDocument" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.checkin']::text[]));

-- ── ForeignGuestReport ──────────────────────────────────────────
ALTER TABLE public."ForeignGuestReport" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ForeignGuestReport";
DROP POLICY IF EXISTS guest_read ON public."ForeignGuestReport";
DROP POLICY IF EXISTS public_read ON public."ForeignGuestReport";
DROP POLICY IF EXISTS member_insert ON public."ForeignGuestReport";
DROP POLICY IF EXISTS staff_insert ON public."ForeignGuestReport";
DROP POLICY IF EXISTS staff_update ON public."ForeignGuestReport";
DROP POLICY IF EXISTS staff_delete ON public."ForeignGuestReport";
REVOKE ALL ON public."ForeignGuestReport" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ForeignGuestReport" TO ff_owner;
GRANT INSERT ON public."ForeignGuestReport" TO ff_owner;
GRANT UPDATE ON public."ForeignGuestReport" TO ff_owner;
GRANT DELETE ON public."ForeignGuestReport" TO ff_owner;
GRANT SELECT ON public."ForeignGuestReport" TO ff_manager;
GRANT INSERT ON public."ForeignGuestReport" TO ff_manager;
GRANT UPDATE ON public."ForeignGuestReport" TO ff_manager;
GRANT DELETE ON public."ForeignGuestReport" TO ff_manager;
GRANT SELECT ON public."ForeignGuestReport" TO ff_custom;
GRANT INSERT ON public."ForeignGuestReport" TO ff_custom;
GRANT UPDATE ON public."ForeignGuestReport" TO ff_custom;
GRANT DELETE ON public."ForeignGuestReport" TO ff_custom;
GRANT SELECT ON public."ForeignGuestReport" TO ff_caretaker;
GRANT INSERT ON public."ForeignGuestReport" TO ff_caretaker;
GRANT UPDATE ON public."ForeignGuestReport" TO ff_caretaker;
GRANT DELETE ON public."ForeignGuestReport" TO ff_caretaker;
CREATE POLICY staff_read ON public."ForeignGuestReport" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['booking.checkin']::text[])));
CREATE POLICY staff_insert ON public."ForeignGuestReport" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.checkin']::text[]));
CREATE POLICY staff_update ON public."ForeignGuestReport" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.checkin']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.checkin']::text[]));
CREATE POLICY staff_delete ON public."ForeignGuestReport" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.checkin']::text[]));

-- ── BookingStatusHistory ────────────────────────────────────────
ALTER TABLE public."BookingStatusHistory" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."BookingStatusHistory";
DROP POLICY IF EXISTS guest_read ON public."BookingStatusHistory";
DROP POLICY IF EXISTS public_read ON public."BookingStatusHistory";
DROP POLICY IF EXISTS member_insert ON public."BookingStatusHistory";
DROP POLICY IF EXISTS staff_insert ON public."BookingStatusHistory";
DROP POLICY IF EXISTS staff_update ON public."BookingStatusHistory";
DROP POLICY IF EXISTS staff_delete ON public."BookingStatusHistory";
REVOKE ALL ON public."BookingStatusHistory" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."BookingStatusHistory" TO ff_owner;
GRANT INSERT ON public."BookingStatusHistory" TO ff_owner;
GRANT SELECT ON public."BookingStatusHistory" TO ff_manager;
GRANT INSERT ON public."BookingStatusHistory" TO ff_manager;
GRANT SELECT ON public."BookingStatusHistory" TO ff_custom;
GRANT INSERT ON public."BookingStatusHistory" TO ff_custom;
GRANT SELECT ON public."BookingStatusHistory" TO ff_caretaker;
GRANT INSERT ON public."BookingStatusHistory" TO ff_caretaker;
GRANT SELECT ON public."BookingStatusHistory" TO ff_kitchen;
CREATE POLICY staff_read ON public."BookingStatusHistory" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['booking.read']::text[])));
CREATE POLICY staff_insert ON public."BookingStatusHistory" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'booking.checkin']::text[]));

-- ── Folio ───────────────────────────────────────────────────────
ALTER TABLE public."Folio" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Folio";
DROP POLICY IF EXISTS guest_read ON public."Folio";
DROP POLICY IF EXISTS public_read ON public."Folio";
DROP POLICY IF EXISTS member_insert ON public."Folio";
DROP POLICY IF EXISTS staff_insert ON public."Folio";
DROP POLICY IF EXISTS staff_update ON public."Folio";
DROP POLICY IF EXISTS staff_delete ON public."Folio";
REVOKE ALL ON public."Folio" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Folio" TO ff_owner;
GRANT INSERT ON public."Folio" TO ff_owner;
GRANT UPDATE ON public."Folio" TO ff_owner;
GRANT DELETE ON public."Folio" TO ff_owner;
GRANT SELECT ON public."Folio" TO ff_manager;
GRANT INSERT ON public."Folio" TO ff_manager;
GRANT UPDATE ON public."Folio" TO ff_manager;
GRANT DELETE ON public."Folio" TO ff_manager;
GRANT SELECT ON public."Folio" TO ff_custom;
GRANT INSERT ON public."Folio" TO ff_custom;
GRANT UPDATE ON public."Folio" TO ff_custom;
GRANT DELETE ON public."Folio" TO ff_custom;
GRANT SELECT ON public."Folio" TO ff_caretaker;
GRANT SELECT ON public."Folio" TO ff_guest;
CREATE POLICY staff_read ON public."Folio" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['folio.read']::text[])));
CREATE POLICY guest_read ON public."Folio" FOR SELECT TO ff_guest
  USING ("bookingId" IN (SELECT app.guest_booking_ids()));
CREATE POLICY staff_insert ON public."Folio" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['folio.manage']::text[]));
CREATE POLICY staff_update ON public."Folio" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['folio.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['folio.manage']::text[]));
CREATE POLICY staff_delete ON public."Folio" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['folio.manage']::text[]));

-- ── FolioLine ───────────────────────────────────────────────────
ALTER TABLE public."FolioLine" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."FolioLine";
DROP POLICY IF EXISTS guest_read ON public."FolioLine";
DROP POLICY IF EXISTS public_read ON public."FolioLine";
DROP POLICY IF EXISTS member_insert ON public."FolioLine";
DROP POLICY IF EXISTS staff_insert ON public."FolioLine";
DROP POLICY IF EXISTS staff_update ON public."FolioLine";
DROP POLICY IF EXISTS staff_delete ON public."FolioLine";
REVOKE ALL ON public."FolioLine" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."FolioLine" TO ff_owner;
GRANT INSERT ON public."FolioLine" TO ff_owner;
GRANT UPDATE ON public."FolioLine" TO ff_owner;
GRANT DELETE ON public."FolioLine" TO ff_owner;
GRANT SELECT ON public."FolioLine" TO ff_manager;
GRANT INSERT ON public."FolioLine" TO ff_manager;
GRANT UPDATE ON public."FolioLine" TO ff_manager;
GRANT DELETE ON public."FolioLine" TO ff_manager;
GRANT SELECT ON public."FolioLine" TO ff_custom;
GRANT INSERT ON public."FolioLine" TO ff_custom;
GRANT UPDATE ON public."FolioLine" TO ff_custom;
GRANT DELETE ON public."FolioLine" TO ff_custom;
GRANT SELECT ON public."FolioLine" TO ff_caretaker;
GRANT INSERT ON public."FolioLine" TO ff_kitchen;
GRANT UPDATE ("id", "organizationId", "propertyId", "folioId", "kind", "serviceDate", "description", "quantity", "taxCategory", "taxRateBp", "sourceType", "sourceId", "approvedByMembershipId", "voidedAt", "voidReason", "replacesLineId", "createdAt", "updatedAt") ON public."FolioLine" TO ff_kitchen;
GRANT DELETE ON public."FolioLine" TO ff_kitchen;
GRANT SELECT ON public."FolioLine" TO ff_guest;
CREATE POLICY staff_read ON public."FolioLine" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['folio.read']::text[])));
CREATE POLICY guest_read ON public."FolioLine" FOR SELECT TO ff_guest
  USING ("folioId" IN (SELECT app.guest_folio_ids()));
CREATE POLICY staff_insert ON public."FolioLine" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['folio.manage', 'kitchen.work']::text[]));
CREATE POLICY staff_update ON public."FolioLine" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['folio.manage', 'kitchen.work']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['folio.manage', 'kitchen.work']::text[]));
CREATE POLICY staff_delete ON public."FolioLine" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['folio.manage', 'kitchen.work']::text[]));

-- ── ServiceRequest ──────────────────────────────────────────────
ALTER TABLE public."ServiceRequest" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ServiceRequest";
DROP POLICY IF EXISTS guest_read ON public."ServiceRequest";
DROP POLICY IF EXISTS public_read ON public."ServiceRequest";
DROP POLICY IF EXISTS member_insert ON public."ServiceRequest";
DROP POLICY IF EXISTS staff_insert ON public."ServiceRequest";
DROP POLICY IF EXISTS staff_update ON public."ServiceRequest";
DROP POLICY IF EXISTS staff_delete ON public."ServiceRequest";
REVOKE ALL ON public."ServiceRequest" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ServiceRequest" TO ff_owner;
GRANT INSERT ON public."ServiceRequest" TO ff_owner;
GRANT UPDATE ON public."ServiceRequest" TO ff_owner;
GRANT DELETE ON public."ServiceRequest" TO ff_owner;
GRANT SELECT ON public."ServiceRequest" TO ff_manager;
GRANT INSERT ON public."ServiceRequest" TO ff_manager;
GRANT UPDATE ON public."ServiceRequest" TO ff_manager;
GRANT DELETE ON public."ServiceRequest" TO ff_manager;
GRANT SELECT ON public."ServiceRequest" TO ff_custom;
GRANT INSERT ON public."ServiceRequest" TO ff_custom;
GRANT UPDATE ON public."ServiceRequest" TO ff_custom;
GRANT DELETE ON public."ServiceRequest" TO ff_custom;
GRANT SELECT ON public."ServiceRequest" TO ff_caretaker;
GRANT INSERT ON public."ServiceRequest" TO ff_caretaker;
GRANT UPDATE ON public."ServiceRequest" TO ff_caretaker;
GRANT DELETE ON public."ServiceRequest" TO ff_caretaker;
GRANT SELECT ON public."ServiceRequest" TO ff_kitchen;
CREATE POLICY staff_read ON public."ServiceRequest" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['booking.read']::text[])));
CREATE POLICY staff_insert ON public."ServiceRequest" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'booking.checkin']::text[]));
CREATE POLICY staff_update ON public."ServiceRequest" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'booking.checkin']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'booking.checkin']::text[]));
CREATE POLICY staff_delete ON public."ServiceRequest" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage', 'booking.checkin']::text[]));

-- ── Incident ────────────────────────────────────────────────────
ALTER TABLE public."Incident" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Incident";
DROP POLICY IF EXISTS guest_read ON public."Incident";
DROP POLICY IF EXISTS public_read ON public."Incident";
DROP POLICY IF EXISTS member_insert ON public."Incident";
DROP POLICY IF EXISTS staff_insert ON public."Incident";
DROP POLICY IF EXISTS staff_update ON public."Incident";
DROP POLICY IF EXISTS staff_delete ON public."Incident";
REVOKE ALL ON public."Incident" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Incident" TO ff_owner;
GRANT INSERT ON public."Incident" TO ff_owner;
GRANT UPDATE ON public."Incident" TO ff_owner;
GRANT DELETE ON public."Incident" TO ff_owner;
GRANT SELECT ON public."Incident" TO ff_manager;
GRANT INSERT ON public."Incident" TO ff_manager;
GRANT UPDATE ON public."Incident" TO ff_manager;
GRANT DELETE ON public."Incident" TO ff_manager;
GRANT SELECT ON public."Incident" TO ff_custom;
GRANT INSERT ON public."Incident" TO ff_custom;
GRANT UPDATE ON public."Incident" TO ff_custom;
GRANT DELETE ON public."Incident" TO ff_custom;
GRANT SELECT ON public."Incident" TO ff_caretaker;
GRANT INSERT ON public."Incident" TO ff_caretaker;
GRANT UPDATE ON public."Incident" TO ff_caretaker;
GRANT DELETE ON public."Incident" TO ff_caretaker;
GRANT SELECT ON public."Incident" TO ff_kitchen;
GRANT INSERT ON public."Incident" TO ff_kitchen;
GRANT UPDATE ON public."Incident" TO ff_kitchen;
GRANT DELETE ON public."Incident" TO ff_kitchen;
CREATE POLICY staff_read ON public."Incident" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['maintenance.read', 'booking.manage']::text[]) OR (app.has_perm("organizationId", 'maintenance.report') AND "reportedByMembershipId" = app.membership_id("organizationId"))));
CREATE POLICY staff_insert ON public."Incident" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.report', 'booking.checkin', 'maintenance.manage']::text[]));
CREATE POLICY staff_update ON public."Incident" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.report', 'booking.checkin', 'maintenance.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.report', 'booking.checkin', 'maintenance.manage']::text[]));
CREATE POLICY staff_delete ON public."Incident" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.report', 'booking.checkin', 'maintenance.manage']::text[]));

-- ── CashCount ───────────────────────────────────────────────────
ALTER TABLE public."CashCount" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."CashCount";
DROP POLICY IF EXISTS guest_read ON public."CashCount";
DROP POLICY IF EXISTS public_read ON public."CashCount";
DROP POLICY IF EXISTS member_insert ON public."CashCount";
DROP POLICY IF EXISTS staff_insert ON public."CashCount";
DROP POLICY IF EXISTS staff_update ON public."CashCount";
DROP POLICY IF EXISTS staff_delete ON public."CashCount";
REVOKE ALL ON public."CashCount" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."CashCount" TO ff_owner;
GRANT INSERT ON public."CashCount" TO ff_owner;
GRANT UPDATE ON public."CashCount" TO ff_owner;
GRANT DELETE ON public."CashCount" TO ff_owner;
GRANT SELECT ON public."CashCount" TO ff_manager;
GRANT INSERT ON public."CashCount" TO ff_manager;
GRANT UPDATE ON public."CashCount" TO ff_manager;
GRANT DELETE ON public."CashCount" TO ff_manager;
GRANT SELECT ON public."CashCount" TO ff_custom;
GRANT INSERT ON public."CashCount" TO ff_custom;
GRANT UPDATE ON public."CashCount" TO ff_custom;
GRANT DELETE ON public."CashCount" TO ff_custom;
GRANT SELECT ON public."CashCount" TO ff_caretaker;
GRANT INSERT ON public."CashCount" TO ff_caretaker;
GRANT UPDATE ON public."CashCount" TO ff_caretaker;
GRANT DELETE ON public."CashCount" TO ff_caretaker;
CREATE POLICY staff_read ON public."CashCount" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read', 'books.statements']::text[]) OR (app.has_perm("organizationId", 'cash.own') AND "countedByMembershipId" = app.membership_id("organizationId"))));
CREATE POLICY staff_insert ON public."CashCount" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['cash.own', 'books.manage']::text[]));
CREATE POLICY staff_update ON public."CashCount" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['cash.own', 'books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['cash.own', 'books.manage']::text[]));
CREATE POLICY staff_delete ON public."CashCount" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['cash.own', 'books.manage']::text[]));

-- ── Sop ─────────────────────────────────────────────────────────
ALTER TABLE public."Sop" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Sop";
DROP POLICY IF EXISTS guest_read ON public."Sop";
DROP POLICY IF EXISTS public_read ON public."Sop";
DROP POLICY IF EXISTS member_insert ON public."Sop";
DROP POLICY IF EXISTS staff_insert ON public."Sop";
DROP POLICY IF EXISTS staff_update ON public."Sop";
DROP POLICY IF EXISTS staff_delete ON public."Sop";
REVOKE ALL ON public."Sop" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Sop" TO ff_owner;
GRANT INSERT ON public."Sop" TO ff_owner;
GRANT UPDATE ON public."Sop" TO ff_owner;
GRANT DELETE ON public."Sop" TO ff_owner;
GRANT SELECT ON public."Sop" TO ff_manager;
GRANT SELECT ON public."Sop" TO ff_custom;
GRANT SELECT ON public."Sop" TO ff_caretaker;
GRANT SELECT ON public."Sop" TO ff_kitchen;
CREATE POLICY staff_read ON public."Sop" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['people.self']::text[])));
CREATE POLICY staff_insert ON public."Sop" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_update ON public."Sop" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));
CREATE POLICY staff_delete ON public."Sop" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['property.manage']::text[]));

-- ── PaymentProviderAccount ──────────────────────────────────────
ALTER TABLE public."PaymentProviderAccount" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."PaymentProviderAccount";
DROP POLICY IF EXISTS guest_read ON public."PaymentProviderAccount";
DROP POLICY IF EXISTS public_read ON public."PaymentProviderAccount";
DROP POLICY IF EXISTS member_insert ON public."PaymentProviderAccount";
DROP POLICY IF EXISTS staff_insert ON public."PaymentProviderAccount";
DROP POLICY IF EXISTS staff_update ON public."PaymentProviderAccount";
DROP POLICY IF EXISTS staff_delete ON public."PaymentProviderAccount";
REVOKE ALL ON public."PaymentProviderAccount" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."PaymentProviderAccount" TO ff_owner;
GRANT INSERT ON public."PaymentProviderAccount" TO ff_owner;
GRANT UPDATE ON public."PaymentProviderAccount" TO ff_owner;
GRANT DELETE ON public."PaymentProviderAccount" TO ff_owner;
GRANT SELECT ON public."PaymentProviderAccount" TO ff_manager;
GRANT SELECT ON public."PaymentProviderAccount" TO ff_custom;
CREATE POLICY staff_read ON public."PaymentProviderAccount" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['payment.verify', 'books.manage']::text[])));
CREATE POLICY staff_insert ON public."PaymentProviderAccount" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_update ON public."PaymentProviderAccount" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_delete ON public."PaymentProviderAccount" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── PaymentIntent ───────────────────────────────────────────────
ALTER TABLE public."PaymentIntent" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."PaymentIntent";
DROP POLICY IF EXISTS guest_read ON public."PaymentIntent";
DROP POLICY IF EXISTS public_read ON public."PaymentIntent";
DROP POLICY IF EXISTS member_insert ON public."PaymentIntent";
DROP POLICY IF EXISTS staff_insert ON public."PaymentIntent";
DROP POLICY IF EXISTS staff_update ON public."PaymentIntent";
DROP POLICY IF EXISTS staff_delete ON public."PaymentIntent";
REVOKE ALL ON public."PaymentIntent" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."PaymentIntent" TO ff_owner;
GRANT INSERT ON public."PaymentIntent" TO ff_owner;
GRANT UPDATE ON public."PaymentIntent" TO ff_owner;
GRANT DELETE ON public."PaymentIntent" TO ff_owner;
GRANT SELECT ON public."PaymentIntent" TO ff_manager;
GRANT INSERT ON public."PaymentIntent" TO ff_manager;
GRANT UPDATE ON public."PaymentIntent" TO ff_manager;
GRANT DELETE ON public."PaymentIntent" TO ff_manager;
GRANT SELECT ON public."PaymentIntent" TO ff_custom;
GRANT INSERT ON public."PaymentIntent" TO ff_custom;
GRANT UPDATE ON public."PaymentIntent" TO ff_custom;
GRANT DELETE ON public."PaymentIntent" TO ff_custom;
GRANT INSERT ON public."PaymentIntent" TO ff_caretaker;
GRANT UPDATE ON public."PaymentIntent" TO ff_caretaker;
GRANT DELETE ON public."PaymentIntent" TO ff_caretaker;
GRANT SELECT ON public."PaymentIntent" TO ff_guest;
CREATE POLICY staff_read ON public."PaymentIntent" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['payment.read']::text[])));
CREATE POLICY guest_read ON public."PaymentIntent" FOR SELECT TO ff_guest
  USING ("bookingId" IN (SELECT app.guest_booking_ids()));
CREATE POLICY staff_insert ON public."PaymentIntent" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.record']::text[]));
CREATE POLICY staff_update ON public."PaymentIntent" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.record']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.record']::text[]));
CREATE POLICY staff_delete ON public."PaymentIntent" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.record']::text[]));

-- ── Receipt ─────────────────────────────────────────────────────
ALTER TABLE public."Receipt" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Receipt";
DROP POLICY IF EXISTS guest_read ON public."Receipt";
DROP POLICY IF EXISTS public_read ON public."Receipt";
DROP POLICY IF EXISTS member_insert ON public."Receipt";
DROP POLICY IF EXISTS staff_insert ON public."Receipt";
DROP POLICY IF EXISTS staff_update ON public."Receipt";
DROP POLICY IF EXISTS staff_delete ON public."Receipt";
REVOKE ALL ON public."Receipt" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Receipt" TO ff_owner;
GRANT INSERT ON public."Receipt" TO ff_owner;
GRANT UPDATE ON public."Receipt" TO ff_owner;
GRANT DELETE ON public."Receipt" TO ff_owner;
GRANT SELECT ON public."Receipt" TO ff_manager;
GRANT INSERT ON public."Receipt" TO ff_manager;
GRANT UPDATE ON public."Receipt" TO ff_manager;
GRANT DELETE ON public."Receipt" TO ff_manager;
GRANT SELECT ON public."Receipt" TO ff_custom;
GRANT INSERT ON public."Receipt" TO ff_custom;
GRANT UPDATE ON public."Receipt" TO ff_custom;
GRANT DELETE ON public."Receipt" TO ff_custom;
GRANT SELECT ON public."Receipt" TO ff_caretaker;
GRANT INSERT ON public."Receipt" TO ff_caretaker;
GRANT UPDATE ON public."Receipt" TO ff_caretaker;
GRANT DELETE ON public."Receipt" TO ff_caretaker;
GRANT SELECT ON public."Receipt" TO ff_guest;
CREATE POLICY staff_read ON public."Receipt" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['payment.read']::text[]) OR (app.has_perm("organizationId", 'payment.record') AND "enteredByMembershipId" = app.membership_id("organizationId"))));
CREATE POLICY guest_read ON public."Receipt" FOR SELECT TO ff_guest
  USING ("contactId" IN (SELECT app.guest_contact_ids()));
CREATE POLICY staff_insert ON public."Receipt" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.record', 'payment.verify']::text[]));
CREATE POLICY staff_update ON public."Receipt" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.record', 'payment.verify']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.record', 'payment.verify']::text[]));
CREATE POLICY staff_delete ON public."Receipt" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.record', 'payment.verify']::text[]));

-- ── ReceiptAllocation ───────────────────────────────────────────
ALTER TABLE public."ReceiptAllocation" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ReceiptAllocation";
DROP POLICY IF EXISTS guest_read ON public."ReceiptAllocation";
DROP POLICY IF EXISTS public_read ON public."ReceiptAllocation";
DROP POLICY IF EXISTS member_insert ON public."ReceiptAllocation";
DROP POLICY IF EXISTS staff_insert ON public."ReceiptAllocation";
DROP POLICY IF EXISTS staff_update ON public."ReceiptAllocation";
DROP POLICY IF EXISTS staff_delete ON public."ReceiptAllocation";
REVOKE ALL ON public."ReceiptAllocation" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ReceiptAllocation" TO ff_owner;
GRANT INSERT ON public."ReceiptAllocation" TO ff_owner;
GRANT UPDATE ON public."ReceiptAllocation" TO ff_owner;
GRANT DELETE ON public."ReceiptAllocation" TO ff_owner;
GRANT SELECT ON public."ReceiptAllocation" TO ff_manager;
GRANT INSERT ON public."ReceiptAllocation" TO ff_manager;
GRANT UPDATE ON public."ReceiptAllocation" TO ff_manager;
GRANT DELETE ON public."ReceiptAllocation" TO ff_manager;
GRANT SELECT ON public."ReceiptAllocation" TO ff_custom;
GRANT INSERT ON public."ReceiptAllocation" TO ff_custom;
GRANT UPDATE ON public."ReceiptAllocation" TO ff_custom;
GRANT DELETE ON public."ReceiptAllocation" TO ff_custom;
GRANT INSERT ON public."ReceiptAllocation" TO ff_caretaker;
GRANT UPDATE ON public."ReceiptAllocation" TO ff_caretaker;
GRANT DELETE ON public."ReceiptAllocation" TO ff_caretaker;
GRANT SELECT ON public."ReceiptAllocation" TO ff_guest;
CREATE POLICY staff_read ON public."ReceiptAllocation" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['payment.read']::text[])));
CREATE POLICY guest_read ON public."ReceiptAllocation" FOR SELECT TO ff_guest
  USING ("bookingId" IN (SELECT app.guest_booking_ids()));
CREATE POLICY staff_insert ON public."ReceiptAllocation" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.record', 'payment.verify']::text[]));
CREATE POLICY staff_update ON public."ReceiptAllocation" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.record', 'payment.verify']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.record', 'payment.verify']::text[]));
CREATE POLICY staff_delete ON public."ReceiptAllocation" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.record', 'payment.verify']::text[]));

-- ── Refund ──────────────────────────────────────────────────────
ALTER TABLE public."Refund" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Refund";
DROP POLICY IF EXISTS guest_read ON public."Refund";
DROP POLICY IF EXISTS public_read ON public."Refund";
DROP POLICY IF EXISTS member_insert ON public."Refund";
DROP POLICY IF EXISTS staff_insert ON public."Refund";
DROP POLICY IF EXISTS staff_update ON public."Refund";
DROP POLICY IF EXISTS staff_delete ON public."Refund";
REVOKE ALL ON public."Refund" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Refund" TO ff_owner;
GRANT INSERT ON public."Refund" TO ff_owner;
GRANT UPDATE ON public."Refund" TO ff_owner;
GRANT DELETE ON public."Refund" TO ff_owner;
GRANT SELECT ON public."Refund" TO ff_manager;
GRANT INSERT ON public."Refund" TO ff_manager;
GRANT UPDATE ON public."Refund" TO ff_manager;
GRANT DELETE ON public."Refund" TO ff_manager;
GRANT SELECT ON public."Refund" TO ff_custom;
GRANT INSERT ON public."Refund" TO ff_custom;
GRANT UPDATE ON public."Refund" TO ff_custom;
GRANT DELETE ON public."Refund" TO ff_custom;
GRANT SELECT ON public."Refund" TO ff_guest;
CREATE POLICY staff_read ON public."Refund" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['payment.read']::text[])));
CREATE POLICY guest_read ON public."Refund" FOR SELECT TO ff_guest
  USING ("bookingId" IN (SELECT app.guest_booking_ids()));
CREATE POLICY staff_insert ON public."Refund" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.verify']::text[]));
CREATE POLICY staff_update ON public."Refund" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.verify']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.verify']::text[]));
CREATE POLICY staff_delete ON public."Refund" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payment.verify']::text[]));

-- ── BookingChangeRequest ────────────────────────────────────────
ALTER TABLE public."BookingChangeRequest" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."BookingChangeRequest";
DROP POLICY IF EXISTS guest_read ON public."BookingChangeRequest";
DROP POLICY IF EXISTS public_read ON public."BookingChangeRequest";
DROP POLICY IF EXISTS member_insert ON public."BookingChangeRequest";
DROP POLICY IF EXISTS staff_insert ON public."BookingChangeRequest";
DROP POLICY IF EXISTS staff_update ON public."BookingChangeRequest";
DROP POLICY IF EXISTS staff_delete ON public."BookingChangeRequest";
REVOKE ALL ON public."BookingChangeRequest" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."BookingChangeRequest" TO ff_owner;
GRANT INSERT ON public."BookingChangeRequest" TO ff_owner;
GRANT UPDATE ON public."BookingChangeRequest" TO ff_owner;
GRANT DELETE ON public."BookingChangeRequest" TO ff_owner;
GRANT SELECT ON public."BookingChangeRequest" TO ff_manager;
GRANT INSERT ON public."BookingChangeRequest" TO ff_manager;
GRANT UPDATE ON public."BookingChangeRequest" TO ff_manager;
GRANT DELETE ON public."BookingChangeRequest" TO ff_manager;
GRANT SELECT ON public."BookingChangeRequest" TO ff_custom;
GRANT INSERT ON public."BookingChangeRequest" TO ff_custom;
GRANT UPDATE ON public."BookingChangeRequest" TO ff_custom;
GRANT DELETE ON public."BookingChangeRequest" TO ff_custom;
GRANT SELECT ON public."BookingChangeRequest" TO ff_caretaker;
GRANT SELECT ("id", "organizationId", "propertyId", "bookingId", "kind", "status", "requested", "note", "newQuoteId", "decidedByMembershipId", "decidedAt", "decisionNote", "requestedByContactId", "createdAt", "updatedAt") ON public."BookingChangeRequest" TO ff_kitchen;
GRANT SELECT ON public."BookingChangeRequest" TO ff_guest;
CREATE POLICY staff_read ON public."BookingChangeRequest" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['booking.read']::text[])));
CREATE POLICY guest_read ON public."BookingChangeRequest" FOR SELECT TO ff_guest
  USING ("bookingId" IN (SELECT app.guest_booking_ids()));
CREATE POLICY staff_insert ON public."BookingChangeRequest" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]));
CREATE POLICY staff_update ON public."BookingChangeRequest" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]));
CREATE POLICY staff_delete ON public."BookingChangeRequest" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['booking.manage']::text[]));

-- ── Settlement ──────────────────────────────────────────────────
ALTER TABLE public."Settlement" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Settlement";
DROP POLICY IF EXISTS guest_read ON public."Settlement";
DROP POLICY IF EXISTS public_read ON public."Settlement";
DROP POLICY IF EXISTS member_insert ON public."Settlement";
DROP POLICY IF EXISTS staff_insert ON public."Settlement";
DROP POLICY IF EXISTS staff_update ON public."Settlement";
DROP POLICY IF EXISTS staff_delete ON public."Settlement";
REVOKE ALL ON public."Settlement" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Settlement" TO ff_owner;
GRANT INSERT ON public."Settlement" TO ff_owner;
GRANT UPDATE ON public."Settlement" TO ff_owner;
GRANT DELETE ON public."Settlement" TO ff_owner;
CREATE POLICY staff_read ON public."Settlement" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read']::text[])));
CREATE POLICY staff_insert ON public."Settlement" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_update ON public."Settlement" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_delete ON public."Settlement" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── SettlementLine ──────────────────────────────────────────────
ALTER TABLE public."SettlementLine" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."SettlementLine";
DROP POLICY IF EXISTS guest_read ON public."SettlementLine";
DROP POLICY IF EXISTS public_read ON public."SettlementLine";
DROP POLICY IF EXISTS member_insert ON public."SettlementLine";
DROP POLICY IF EXISTS staff_insert ON public."SettlementLine";
DROP POLICY IF EXISTS staff_update ON public."SettlementLine";
DROP POLICY IF EXISTS staff_delete ON public."SettlementLine";
REVOKE ALL ON public."SettlementLine" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."SettlementLine" TO ff_owner;
GRANT INSERT ON public."SettlementLine" TO ff_owner;
GRANT UPDATE ON public."SettlementLine" TO ff_owner;
GRANT DELETE ON public."SettlementLine" TO ff_owner;
CREATE POLICY staff_read ON public."SettlementLine" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read']::text[])));
CREATE POLICY staff_insert ON public."SettlementLine" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_update ON public."SettlementLine" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_delete ON public."SettlementLine" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── Invoice ─────────────────────────────────────────────────────
ALTER TABLE public."Invoice" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Invoice";
DROP POLICY IF EXISTS guest_read ON public."Invoice";
DROP POLICY IF EXISTS public_read ON public."Invoice";
DROP POLICY IF EXISTS member_insert ON public."Invoice";
DROP POLICY IF EXISTS staff_insert ON public."Invoice";
DROP POLICY IF EXISTS staff_update ON public."Invoice";
DROP POLICY IF EXISTS staff_delete ON public."Invoice";
REVOKE ALL ON public."Invoice" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Invoice" TO ff_owner;
GRANT INSERT ON public."Invoice" TO ff_owner;
GRANT UPDATE ON public."Invoice" TO ff_owner;
GRANT DELETE ON public."Invoice" TO ff_owner;
GRANT SELECT ON public."Invoice" TO ff_manager;
GRANT INSERT ON public."Invoice" TO ff_manager;
GRANT UPDATE ON public."Invoice" TO ff_manager;
GRANT DELETE ON public."Invoice" TO ff_manager;
GRANT SELECT ON public."Invoice" TO ff_custom;
GRANT INSERT ON public."Invoice" TO ff_custom;
GRANT UPDATE ON public."Invoice" TO ff_custom;
GRANT DELETE ON public."Invoice" TO ff_custom;
GRANT SELECT ON public."Invoice" TO ff_guest;
CREATE POLICY staff_read ON public."Invoice" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['invoice.read']::text[])));
CREATE POLICY guest_read ON public."Invoice" FOR SELECT TO ff_guest
  USING ("bookingId" IN (SELECT app.guest_booking_ids()));
CREATE POLICY staff_insert ON public."Invoice" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['invoice.manage']::text[]));
CREATE POLICY staff_update ON public."Invoice" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['invoice.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['invoice.manage']::text[]));
CREATE POLICY staff_delete ON public."Invoice" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['invoice.manage']::text[]));

-- ── InvoiceLine ─────────────────────────────────────────────────
ALTER TABLE public."InvoiceLine" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."InvoiceLine";
DROP POLICY IF EXISTS guest_read ON public."InvoiceLine";
DROP POLICY IF EXISTS public_read ON public."InvoiceLine";
DROP POLICY IF EXISTS member_insert ON public."InvoiceLine";
DROP POLICY IF EXISTS staff_insert ON public."InvoiceLine";
DROP POLICY IF EXISTS staff_update ON public."InvoiceLine";
DROP POLICY IF EXISTS staff_delete ON public."InvoiceLine";
REVOKE ALL ON public."InvoiceLine" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."InvoiceLine" TO ff_owner;
GRANT INSERT ON public."InvoiceLine" TO ff_owner;
GRANT UPDATE ON public."InvoiceLine" TO ff_owner;
GRANT DELETE ON public."InvoiceLine" TO ff_owner;
GRANT SELECT ON public."InvoiceLine" TO ff_manager;
GRANT INSERT ON public."InvoiceLine" TO ff_manager;
GRANT UPDATE ON public."InvoiceLine" TO ff_manager;
GRANT DELETE ON public."InvoiceLine" TO ff_manager;
GRANT SELECT ON public."InvoiceLine" TO ff_custom;
GRANT INSERT ON public."InvoiceLine" TO ff_custom;
GRANT UPDATE ON public."InvoiceLine" TO ff_custom;
GRANT DELETE ON public."InvoiceLine" TO ff_custom;
GRANT SELECT ON public."InvoiceLine" TO ff_guest;
CREATE POLICY staff_read ON public."InvoiceLine" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['invoice.read']::text[])));
CREATE POLICY guest_read ON public."InvoiceLine" FOR SELECT TO ff_guest
  USING ("invoiceId" IN (SELECT app.guest_invoice_ids()));
CREATE POLICY staff_insert ON public."InvoiceLine" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['invoice.manage']::text[]));
CREATE POLICY staff_update ON public."InvoiceLine" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['invoice.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['invoice.manage']::text[]));
CREATE POLICY staff_delete ON public."InvoiceLine" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['invoice.manage']::text[]));

-- ── InvoiceReceiptLink ──────────────────────────────────────────
ALTER TABLE public."InvoiceReceiptLink" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."InvoiceReceiptLink";
DROP POLICY IF EXISTS guest_read ON public."InvoiceReceiptLink";
DROP POLICY IF EXISTS public_read ON public."InvoiceReceiptLink";
DROP POLICY IF EXISTS member_insert ON public."InvoiceReceiptLink";
DROP POLICY IF EXISTS staff_insert ON public."InvoiceReceiptLink";
DROP POLICY IF EXISTS staff_update ON public."InvoiceReceiptLink";
DROP POLICY IF EXISTS staff_delete ON public."InvoiceReceiptLink";
REVOKE ALL ON public."InvoiceReceiptLink" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."InvoiceReceiptLink" TO ff_owner;
GRANT INSERT ON public."InvoiceReceiptLink" TO ff_owner;
GRANT UPDATE ON public."InvoiceReceiptLink" TO ff_owner;
GRANT DELETE ON public."InvoiceReceiptLink" TO ff_owner;
GRANT SELECT ON public."InvoiceReceiptLink" TO ff_manager;
GRANT INSERT ON public."InvoiceReceiptLink" TO ff_manager;
GRANT UPDATE ON public."InvoiceReceiptLink" TO ff_manager;
GRANT DELETE ON public."InvoiceReceiptLink" TO ff_manager;
GRANT SELECT ON public."InvoiceReceiptLink" TO ff_custom;
GRANT INSERT ON public."InvoiceReceiptLink" TO ff_custom;
GRANT UPDATE ON public."InvoiceReceiptLink" TO ff_custom;
GRANT DELETE ON public."InvoiceReceiptLink" TO ff_custom;
CREATE POLICY staff_read ON public."InvoiceReceiptLink" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['invoice.read']::text[])));
CREATE POLICY staff_insert ON public."InvoiceReceiptLink" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['invoice.manage']::text[]));
CREATE POLICY staff_update ON public."InvoiceReceiptLink" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['invoice.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['invoice.manage']::text[]));
CREATE POLICY staff_delete ON public."InvoiceReceiptLink" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['invoice.manage']::text[]));

-- ── NotificationTemplate ────────────────────────────────────────
ALTER TABLE public."NotificationTemplate" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."NotificationTemplate";
DROP POLICY IF EXISTS guest_read ON public."NotificationTemplate";
DROP POLICY IF EXISTS public_read ON public."NotificationTemplate";
DROP POLICY IF EXISTS member_insert ON public."NotificationTemplate";
DROP POLICY IF EXISTS staff_insert ON public."NotificationTemplate";
DROP POLICY IF EXISTS staff_update ON public."NotificationTemplate";
DROP POLICY IF EXISTS staff_delete ON public."NotificationTemplate";
REVOKE ALL ON public."NotificationTemplate" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."NotificationTemplate" TO ff_owner;
GRANT INSERT ON public."NotificationTemplate" TO ff_owner;
GRANT UPDATE ON public."NotificationTemplate" TO ff_owner;
GRANT DELETE ON public."NotificationTemplate" TO ff_owner;
CREATE POLICY staff_read ON public."NotificationTemplate" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['notification.manage']::text[])));
CREATE POLICY staff_insert ON public."NotificationTemplate" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));
CREATE POLICY staff_update ON public."NotificationTemplate" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));
CREATE POLICY staff_delete ON public."NotificationTemplate" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));

-- ── AutomationRule ──────────────────────────────────────────────
ALTER TABLE public."AutomationRule" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."AutomationRule";
DROP POLICY IF EXISTS guest_read ON public."AutomationRule";
DROP POLICY IF EXISTS public_read ON public."AutomationRule";
DROP POLICY IF EXISTS member_insert ON public."AutomationRule";
DROP POLICY IF EXISTS staff_insert ON public."AutomationRule";
DROP POLICY IF EXISTS staff_update ON public."AutomationRule";
DROP POLICY IF EXISTS staff_delete ON public."AutomationRule";
REVOKE ALL ON public."AutomationRule" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."AutomationRule" TO ff_owner;
GRANT INSERT ON public."AutomationRule" TO ff_owner;
GRANT UPDATE ON public."AutomationRule" TO ff_owner;
GRANT DELETE ON public."AutomationRule" TO ff_owner;
CREATE POLICY staff_read ON public."AutomationRule" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['notification.manage']::text[])));
CREATE POLICY staff_insert ON public."AutomationRule" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));
CREATE POLICY staff_update ON public."AutomationRule" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));
CREATE POLICY staff_delete ON public."AutomationRule" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));

-- ── Notification ────────────────────────────────────────────────
ALTER TABLE public."Notification" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Notification";
DROP POLICY IF EXISTS guest_read ON public."Notification";
DROP POLICY IF EXISTS public_read ON public."Notification";
DROP POLICY IF EXISTS member_insert ON public."Notification";
DROP POLICY IF EXISTS staff_insert ON public."Notification";
DROP POLICY IF EXISTS staff_update ON public."Notification";
DROP POLICY IF EXISTS staff_delete ON public."Notification";
REVOKE ALL ON public."Notification" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Notification" TO ff_owner;
GRANT INSERT ON public."Notification" TO ff_owner;
GRANT UPDATE ON public."Notification" TO ff_owner;
GRANT DELETE ON public."Notification" TO ff_owner;
GRANT SELECT ON public."Notification" TO ff_manager;
GRANT INSERT ON public."Notification" TO ff_manager;
GRANT SELECT ON public."Notification" TO ff_custom;
GRANT INSERT ON public."Notification" TO ff_custom;
GRANT SELECT ON public."Notification" TO ff_caretaker;
GRANT INSERT ON public."Notification" TO ff_caretaker;
GRANT SELECT ON public."Notification" TO ff_kitchen;
GRANT INSERT ON public."Notification" TO ff_kitchen;
GRANT INSERT ON public."Notification" TO ff_guest;
CREATE POLICY staff_read ON public."Notification" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]) OR (app.has_perm("organizationId", 'people.self') AND "membershipId" = app.membership_id("organizationId"))));
CREATE POLICY member_insert ON public."Notification" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest
  WITH CHECK (app.is_member("organizationId") OR app.is_guest_of("organizationId"));
CREATE POLICY staff_update ON public."Notification" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));
CREATE POLICY staff_delete ON public."Notification" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));

-- ── OutboxEvent ─────────────────────────────────────────────────
ALTER TABLE public."OutboxEvent" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."OutboxEvent";
DROP POLICY IF EXISTS guest_read ON public."OutboxEvent";
DROP POLICY IF EXISTS public_read ON public."OutboxEvent";
DROP POLICY IF EXISTS member_insert ON public."OutboxEvent";
DROP POLICY IF EXISTS staff_insert ON public."OutboxEvent";
DROP POLICY IF EXISTS staff_update ON public."OutboxEvent";
DROP POLICY IF EXISTS staff_delete ON public."OutboxEvent";
REVOKE ALL ON public."OutboxEvent" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."OutboxEvent" TO ff_owner;
GRANT INSERT ON public."OutboxEvent" TO ff_owner;
GRANT UPDATE ON public."OutboxEvent" TO ff_owner;
GRANT DELETE ON public."OutboxEvent" TO ff_owner;
GRANT INSERT ON public."OutboxEvent" TO ff_manager;
GRANT INSERT ON public."OutboxEvent" TO ff_custom;
GRANT INSERT ON public."OutboxEvent" TO ff_caretaker;
GRANT INSERT ON public."OutboxEvent" TO ff_kitchen;
GRANT INSERT ON public."OutboxEvent" TO ff_guest;
CREATE POLICY staff_read ON public."OutboxEvent" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['notification.manage']::text[])));
CREATE POLICY member_insert ON public."OutboxEvent" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest
  WITH CHECK (app.is_member("organizationId") OR app.is_guest_of("organizationId"));
CREATE POLICY staff_update ON public."OutboxEvent" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));
CREATE POLICY staff_delete ON public."OutboxEvent" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));

-- ── PushSubscription ────────────────────────────────────────────
ALTER TABLE public."PushSubscription" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."PushSubscription";
DROP POLICY IF EXISTS guest_read ON public."PushSubscription";
DROP POLICY IF EXISTS public_read ON public."PushSubscription";
DROP POLICY IF EXISTS member_insert ON public."PushSubscription";
DROP POLICY IF EXISTS staff_insert ON public."PushSubscription";
DROP POLICY IF EXISTS staff_update ON public."PushSubscription";
DROP POLICY IF EXISTS staff_delete ON public."PushSubscription";
REVOKE ALL ON public."PushSubscription" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."PushSubscription" TO ff_owner;
GRANT INSERT ON public."PushSubscription" TO ff_owner;
GRANT UPDATE ON public."PushSubscription" TO ff_owner;
GRANT DELETE ON public."PushSubscription" TO ff_owner;
GRANT SELECT ON public."PushSubscription" TO ff_manager;
GRANT SELECT ON public."PushSubscription" TO ff_custom;
GRANT SELECT ON public."PushSubscription" TO ff_caretaker;
GRANT SELECT ON public."PushSubscription" TO ff_kitchen;
CREATE POLICY staff_read ON public."PushSubscription" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]) OR (app.has_perm("organizationId", 'people.self') AND "membershipId" = app.membership_id("organizationId"))));
CREATE POLICY staff_insert ON public."PushSubscription" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));
CREATE POLICY staff_update ON public."PushSubscription" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));
CREATE POLICY staff_delete ON public."PushSubscription" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));

-- ── GuestInfo ───────────────────────────────────────────────────
ALTER TABLE public."GuestInfo" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."GuestInfo";
DROP POLICY IF EXISTS guest_read ON public."GuestInfo";
DROP POLICY IF EXISTS public_read ON public."GuestInfo";
DROP POLICY IF EXISTS member_insert ON public."GuestInfo";
DROP POLICY IF EXISTS staff_insert ON public."GuestInfo";
DROP POLICY IF EXISTS staff_update ON public."GuestInfo";
DROP POLICY IF EXISTS staff_delete ON public."GuestInfo";
REVOKE ALL ON public."GuestInfo" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."GuestInfo" TO ff_owner;
GRANT INSERT ON public."GuestInfo" TO ff_owner;
GRANT UPDATE ON public."GuestInfo" TO ff_owner;
GRANT DELETE ON public."GuestInfo" TO ff_owner;
GRANT SELECT ON public."GuestInfo" TO ff_manager;
GRANT SELECT ON public."GuestInfo" TO ff_custom;
GRANT SELECT ON public."GuestInfo" TO ff_caretaker;
GRANT SELECT ON public."GuestInfo" TO ff_kitchen;
CREATE POLICY staff_read ON public."GuestInfo" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['booking.read', 'notification.manage']::text[])));
CREATE POLICY staff_insert ON public."GuestInfo" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage', 'property.manage']::text[]));
CREATE POLICY staff_update ON public."GuestInfo" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage', 'property.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage', 'property.manage']::text[]));
CREATE POLICY staff_delete ON public."GuestInfo" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage', 'property.manage']::text[]));

-- ── DigestRun ───────────────────────────────────────────────────
ALTER TABLE public."DigestRun" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."DigestRun";
DROP POLICY IF EXISTS guest_read ON public."DigestRun";
DROP POLICY IF EXISTS public_read ON public."DigestRun";
DROP POLICY IF EXISTS member_insert ON public."DigestRun";
DROP POLICY IF EXISTS staff_insert ON public."DigestRun";
DROP POLICY IF EXISTS staff_update ON public."DigestRun";
DROP POLICY IF EXISTS staff_delete ON public."DigestRun";
REVOKE ALL ON public."DigestRun" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."DigestRun" TO ff_owner;
GRANT INSERT ON public."DigestRun" TO ff_owner;
GRANT UPDATE ON public."DigestRun" TO ff_owner;
GRANT DELETE ON public."DigestRun" TO ff_owner;
CREATE POLICY staff_read ON public."DigestRun" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['notification.manage']::text[])));
CREATE POLICY staff_insert ON public."DigestRun" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));
CREATE POLICY staff_update ON public."DigestRun" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));
CREATE POLICY staff_delete ON public."DigestRun" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['notification.manage']::text[]));

-- ── TaskTemplate ────────────────────────────────────────────────
ALTER TABLE public."TaskTemplate" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."TaskTemplate";
DROP POLICY IF EXISTS guest_read ON public."TaskTemplate";
DROP POLICY IF EXISTS public_read ON public."TaskTemplate";
DROP POLICY IF EXISTS member_insert ON public."TaskTemplate";
DROP POLICY IF EXISTS staff_insert ON public."TaskTemplate";
DROP POLICY IF EXISTS staff_update ON public."TaskTemplate";
DROP POLICY IF EXISTS staff_delete ON public."TaskTemplate";
REVOKE ALL ON public."TaskTemplate" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."TaskTemplate" TO ff_owner;
GRANT INSERT ON public."TaskTemplate" TO ff_owner;
GRANT UPDATE ON public."TaskTemplate" TO ff_owner;
GRANT DELETE ON public."TaskTemplate" TO ff_owner;
GRANT SELECT ON public."TaskTemplate" TO ff_manager;
GRANT INSERT ON public."TaskTemplate" TO ff_manager;
GRANT UPDATE ON public."TaskTemplate" TO ff_manager;
GRANT DELETE ON public."TaskTemplate" TO ff_manager;
GRANT SELECT ON public."TaskTemplate" TO ff_custom;
GRANT INSERT ON public."TaskTemplate" TO ff_custom;
GRANT UPDATE ON public."TaskTemplate" TO ff_custom;
GRANT DELETE ON public."TaskTemplate" TO ff_custom;
GRANT SELECT ON public."TaskTemplate" TO ff_caretaker;
GRANT SELECT ON public."TaskTemplate" TO ff_kitchen;
CREATE POLICY staff_read ON public."TaskTemplate" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['task.read']::text[])));
CREATE POLICY staff_insert ON public."TaskTemplate" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.manage']::text[]));
CREATE POLICY staff_update ON public."TaskTemplate" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.manage']::text[]));
CREATE POLICY staff_delete ON public."TaskTemplate" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.manage']::text[]));

-- ── ChecklistVersion ────────────────────────────────────────────
ALTER TABLE public."ChecklistVersion" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ChecklistVersion";
DROP POLICY IF EXISTS guest_read ON public."ChecklistVersion";
DROP POLICY IF EXISTS public_read ON public."ChecklistVersion";
DROP POLICY IF EXISTS member_insert ON public."ChecklistVersion";
DROP POLICY IF EXISTS staff_insert ON public."ChecklistVersion";
DROP POLICY IF EXISTS staff_update ON public."ChecklistVersion";
DROP POLICY IF EXISTS staff_delete ON public."ChecklistVersion";
REVOKE ALL ON public."ChecklistVersion" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ChecklistVersion" TO ff_owner;
GRANT INSERT ON public."ChecklistVersion" TO ff_owner;
GRANT UPDATE ON public."ChecklistVersion" TO ff_owner;
GRANT DELETE ON public."ChecklistVersion" TO ff_owner;
GRANT SELECT ON public."ChecklistVersion" TO ff_manager;
GRANT INSERT ON public."ChecklistVersion" TO ff_manager;
GRANT UPDATE ON public."ChecklistVersion" TO ff_manager;
GRANT DELETE ON public."ChecklistVersion" TO ff_manager;
GRANT SELECT ON public."ChecklistVersion" TO ff_custom;
GRANT INSERT ON public."ChecklistVersion" TO ff_custom;
GRANT UPDATE ON public."ChecklistVersion" TO ff_custom;
GRANT DELETE ON public."ChecklistVersion" TO ff_custom;
GRANT SELECT ON public."ChecklistVersion" TO ff_caretaker;
GRANT SELECT ON public."ChecklistVersion" TO ff_kitchen;
CREATE POLICY staff_read ON public."ChecklistVersion" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['task.read']::text[])));
CREATE POLICY staff_insert ON public."ChecklistVersion" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.manage']::text[]));
CREATE POLICY staff_update ON public."ChecklistVersion" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.manage']::text[]));
CREATE POLICY staff_delete ON public."ChecklistVersion" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.manage']::text[]));

-- ── Task ────────────────────────────────────────────────────────
ALTER TABLE public."Task" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Task";
DROP POLICY IF EXISTS guest_read ON public."Task";
DROP POLICY IF EXISTS public_read ON public."Task";
DROP POLICY IF EXISTS member_insert ON public."Task";
DROP POLICY IF EXISTS staff_insert ON public."Task";
DROP POLICY IF EXISTS staff_update ON public."Task";
DROP POLICY IF EXISTS staff_delete ON public."Task";
REVOKE ALL ON public."Task" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Task" TO ff_owner;
GRANT INSERT ON public."Task" TO ff_owner;
GRANT UPDATE ON public."Task" TO ff_owner;
GRANT DELETE ON public."Task" TO ff_owner;
GRANT SELECT ON public."Task" TO ff_manager;
GRANT INSERT ON public."Task" TO ff_manager;
GRANT UPDATE ON public."Task" TO ff_manager;
GRANT DELETE ON public."Task" TO ff_manager;
GRANT SELECT ON public."Task" TO ff_custom;
GRANT INSERT ON public."Task" TO ff_custom;
GRANT UPDATE ON public."Task" TO ff_custom;
GRANT DELETE ON public."Task" TO ff_custom;
GRANT SELECT ON public."Task" TO ff_caretaker;
GRANT INSERT ON public."Task" TO ff_caretaker;
GRANT UPDATE ON public."Task" TO ff_caretaker;
GRANT DELETE ON public."Task" TO ff_caretaker;
GRANT SELECT ON public."Task" TO ff_kitchen;
GRANT INSERT ON public."Task" TO ff_kitchen;
GRANT UPDATE ON public."Task" TO ff_kitchen;
GRANT DELETE ON public."Task" TO ff_kitchen;
CREATE POLICY staff_read ON public."Task" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['task.read']::text[])));
CREATE POLICY staff_insert ON public."Task" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.work', 'task.manage']::text[]));
CREATE POLICY staff_update ON public."Task" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.work', 'task.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.work', 'task.manage']::text[]));
CREATE POLICY staff_delete ON public."Task" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.work', 'task.manage']::text[]));

-- ── TaskEvidence ────────────────────────────────────────────────
ALTER TABLE public."TaskEvidence" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."TaskEvidence";
DROP POLICY IF EXISTS guest_read ON public."TaskEvidence";
DROP POLICY IF EXISTS public_read ON public."TaskEvidence";
DROP POLICY IF EXISTS member_insert ON public."TaskEvidence";
DROP POLICY IF EXISTS staff_insert ON public."TaskEvidence";
DROP POLICY IF EXISTS staff_update ON public."TaskEvidence";
DROP POLICY IF EXISTS staff_delete ON public."TaskEvidence";
REVOKE ALL ON public."TaskEvidence" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."TaskEvidence" TO ff_owner;
GRANT INSERT ON public."TaskEvidence" TO ff_owner;
GRANT UPDATE ON public."TaskEvidence" TO ff_owner;
GRANT DELETE ON public."TaskEvidence" TO ff_owner;
GRANT SELECT ON public."TaskEvidence" TO ff_manager;
GRANT INSERT ON public."TaskEvidence" TO ff_manager;
GRANT UPDATE ON public."TaskEvidence" TO ff_manager;
GRANT DELETE ON public."TaskEvidence" TO ff_manager;
GRANT SELECT ON public."TaskEvidence" TO ff_custom;
GRANT INSERT ON public."TaskEvidence" TO ff_custom;
GRANT UPDATE ON public."TaskEvidence" TO ff_custom;
GRANT DELETE ON public."TaskEvidence" TO ff_custom;
GRANT SELECT ON public."TaskEvidence" TO ff_caretaker;
GRANT INSERT ON public."TaskEvidence" TO ff_caretaker;
GRANT UPDATE ON public."TaskEvidence" TO ff_caretaker;
GRANT DELETE ON public."TaskEvidence" TO ff_caretaker;
GRANT SELECT ON public."TaskEvidence" TO ff_kitchen;
GRANT INSERT ON public."TaskEvidence" TO ff_kitchen;
GRANT UPDATE ON public."TaskEvidence" TO ff_kitchen;
GRANT DELETE ON public."TaskEvidence" TO ff_kitchen;
CREATE POLICY staff_read ON public."TaskEvidence" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['task.read']::text[])));
CREATE POLICY staff_insert ON public."TaskEvidence" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.work', 'task.manage']::text[]));
CREATE POLICY staff_update ON public."TaskEvidence" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.work', 'task.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.work', 'task.manage']::text[]));
CREATE POLICY staff_delete ON public."TaskEvidence" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['task.work', 'task.manage']::text[]));

-- ── Asset ───────────────────────────────────────────────────────
ALTER TABLE public."Asset" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Asset";
DROP POLICY IF EXISTS guest_read ON public."Asset";
DROP POLICY IF EXISTS public_read ON public."Asset";
DROP POLICY IF EXISTS member_insert ON public."Asset";
DROP POLICY IF EXISTS staff_insert ON public."Asset";
DROP POLICY IF EXISTS staff_update ON public."Asset";
DROP POLICY IF EXISTS staff_delete ON public."Asset";
REVOKE ALL ON public."Asset" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Asset" TO ff_owner;
GRANT INSERT ON public."Asset" TO ff_owner;
GRANT UPDATE ON public."Asset" TO ff_owner;
GRANT DELETE ON public."Asset" TO ff_owner;
GRANT SELECT ON public."Asset" TO ff_manager;
GRANT INSERT ON public."Asset" TO ff_manager;
GRANT UPDATE ON public."Asset" TO ff_manager;
GRANT DELETE ON public."Asset" TO ff_manager;
GRANT SELECT ON public."Asset" TO ff_custom;
GRANT INSERT ON public."Asset" TO ff_custom;
GRANT UPDATE ON public."Asset" TO ff_custom;
GRANT DELETE ON public."Asset" TO ff_custom;
GRANT SELECT ON public."Asset" TO ff_caretaker;
CREATE POLICY staff_read ON public."Asset" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['maintenance.read']::text[])));
CREATE POLICY staff_insert ON public."Asset" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.manage']::text[]));
CREATE POLICY staff_update ON public."Asset" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.manage']::text[]));
CREATE POLICY staff_delete ON public."Asset" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.manage']::text[]));

-- ── AmcContract ─────────────────────────────────────────────────
ALTER TABLE public."AmcContract" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."AmcContract";
DROP POLICY IF EXISTS guest_read ON public."AmcContract";
DROP POLICY IF EXISTS public_read ON public."AmcContract";
DROP POLICY IF EXISTS member_insert ON public."AmcContract";
DROP POLICY IF EXISTS staff_insert ON public."AmcContract";
DROP POLICY IF EXISTS staff_update ON public."AmcContract";
DROP POLICY IF EXISTS staff_delete ON public."AmcContract";
REVOKE ALL ON public."AmcContract" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."AmcContract" TO ff_owner;
GRANT INSERT ON public."AmcContract" TO ff_owner;
GRANT UPDATE ON public."AmcContract" TO ff_owner;
GRANT DELETE ON public."AmcContract" TO ff_owner;
GRANT SELECT ON public."AmcContract" TO ff_manager;
GRANT INSERT ON public."AmcContract" TO ff_manager;
GRANT UPDATE ON public."AmcContract" TO ff_manager;
GRANT DELETE ON public."AmcContract" TO ff_manager;
GRANT SELECT ON public."AmcContract" TO ff_custom;
GRANT INSERT ON public."AmcContract" TO ff_custom;
GRANT UPDATE ON public."AmcContract" TO ff_custom;
GRANT DELETE ON public."AmcContract" TO ff_custom;
GRANT SELECT ON public."AmcContract" TO ff_caretaker;
CREATE POLICY staff_read ON public."AmcContract" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['maintenance.read']::text[])));
CREATE POLICY staff_insert ON public."AmcContract" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.manage']::text[]));
CREATE POLICY staff_update ON public."AmcContract" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.manage']::text[]));
CREATE POLICY staff_delete ON public."AmcContract" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.manage']::text[]));

-- ── MeterReading ────────────────────────────────────────────────
ALTER TABLE public."MeterReading" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."MeterReading";
DROP POLICY IF EXISTS guest_read ON public."MeterReading";
DROP POLICY IF EXISTS public_read ON public."MeterReading";
DROP POLICY IF EXISTS member_insert ON public."MeterReading";
DROP POLICY IF EXISTS staff_insert ON public."MeterReading";
DROP POLICY IF EXISTS staff_update ON public."MeterReading";
DROP POLICY IF EXISTS staff_delete ON public."MeterReading";
REVOKE ALL ON public."MeterReading" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."MeterReading" TO ff_owner;
GRANT INSERT ON public."MeterReading" TO ff_owner;
GRANT UPDATE ON public."MeterReading" TO ff_owner;
GRANT DELETE ON public."MeterReading" TO ff_owner;
GRANT SELECT ON public."MeterReading" TO ff_manager;
GRANT INSERT ON public."MeterReading" TO ff_manager;
GRANT UPDATE ON public."MeterReading" TO ff_manager;
GRANT DELETE ON public."MeterReading" TO ff_manager;
GRANT SELECT ON public."MeterReading" TO ff_custom;
GRANT INSERT ON public."MeterReading" TO ff_custom;
GRANT UPDATE ON public."MeterReading" TO ff_custom;
GRANT DELETE ON public."MeterReading" TO ff_custom;
GRANT SELECT ON public."MeterReading" TO ff_caretaker;
GRANT INSERT ON public."MeterReading" TO ff_caretaker;
GRANT UPDATE ON public."MeterReading" TO ff_caretaker;
GRANT DELETE ON public."MeterReading" TO ff_caretaker;
GRANT INSERT ON public."MeterReading" TO ff_kitchen;
GRANT UPDATE ON public."MeterReading" TO ff_kitchen;
GRANT DELETE ON public."MeterReading" TO ff_kitchen;
CREATE POLICY staff_read ON public."MeterReading" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['maintenance.read']::text[])));
CREATE POLICY staff_insert ON public."MeterReading" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.report', 'maintenance.manage']::text[]));
CREATE POLICY staff_update ON public."MeterReading" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.report', 'maintenance.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.report', 'maintenance.manage']::text[]));
CREATE POLICY staff_delete ON public."MeterReading" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.report', 'maintenance.manage']::text[]));

-- ── WorkOrder ───────────────────────────────────────────────────
ALTER TABLE public."WorkOrder" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."WorkOrder";
DROP POLICY IF EXISTS guest_read ON public."WorkOrder";
DROP POLICY IF EXISTS public_read ON public."WorkOrder";
DROP POLICY IF EXISTS member_insert ON public."WorkOrder";
DROP POLICY IF EXISTS staff_insert ON public."WorkOrder";
DROP POLICY IF EXISTS staff_update ON public."WorkOrder";
DROP POLICY IF EXISTS staff_delete ON public."WorkOrder";
REVOKE ALL ON public."WorkOrder" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."WorkOrder" TO ff_owner;
GRANT INSERT ON public."WorkOrder" TO ff_owner;
GRANT UPDATE ON public."WorkOrder" TO ff_owner;
GRANT DELETE ON public."WorkOrder" TO ff_owner;
GRANT SELECT ON public."WorkOrder" TO ff_manager;
GRANT INSERT ON public."WorkOrder" TO ff_manager;
GRANT UPDATE ON public."WorkOrder" TO ff_manager;
GRANT DELETE ON public."WorkOrder" TO ff_manager;
GRANT SELECT ON public."WorkOrder" TO ff_custom;
GRANT INSERT ON public."WorkOrder" TO ff_custom;
GRANT UPDATE ON public."WorkOrder" TO ff_custom;
GRANT DELETE ON public."WorkOrder" TO ff_custom;
GRANT SELECT ON public."WorkOrder" TO ff_caretaker;
GRANT INSERT ON public."WorkOrder" TO ff_caretaker;
GRANT UPDATE ON public."WorkOrder" TO ff_caretaker;
GRANT DELETE ON public."WorkOrder" TO ff_caretaker;
GRANT SELECT ("id", "organizationId", "propertyId", "title", "description", "state", "priority", "isSafetyCritical", "isPreventive", "assetId", "unitId", "vendorId", "approvedByMembershipId", "ownerMembershipId", "blocksUnit", "downtimeStart", "downtimeEnd", "affectedBookingIds", "isRepeatFault", "warrantyClaim", "closedAt", "createdAt", "updatedAt") ON public."WorkOrder" TO ff_kitchen;
GRANT INSERT ON public."WorkOrder" TO ff_kitchen;
GRANT UPDATE ("id", "organizationId", "propertyId", "title", "description", "state", "priority", "isSafetyCritical", "isPreventive", "assetId", "unitId", "vendorId", "approvedByMembershipId", "ownerMembershipId", "blocksUnit", "downtimeStart", "downtimeEnd", "affectedBookingIds", "isRepeatFault", "warrantyClaim", "closedAt", "createdAt", "updatedAt") ON public."WorkOrder" TO ff_kitchen;
GRANT DELETE ON public."WorkOrder" TO ff_kitchen;
CREATE POLICY staff_read ON public."WorkOrder" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['maintenance.read']::text[]) OR (app.has_perm("organizationId", 'maintenance.report') AND "ownerMembershipId" = app.membership_id("organizationId"))));
CREATE POLICY staff_insert ON public."WorkOrder" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.report', 'maintenance.manage']::text[]));
CREATE POLICY staff_update ON public."WorkOrder" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.report', 'maintenance.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.report', 'maintenance.manage']::text[]));
CREATE POLICY staff_delete ON public."WorkOrder" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['maintenance.report', 'maintenance.manage']::text[]));

-- ── StockItem ───────────────────────────────────────────────────
ALTER TABLE public."StockItem" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."StockItem";
DROP POLICY IF EXISTS guest_read ON public."StockItem";
DROP POLICY IF EXISTS public_read ON public."StockItem";
DROP POLICY IF EXISTS member_insert ON public."StockItem";
DROP POLICY IF EXISTS staff_insert ON public."StockItem";
DROP POLICY IF EXISTS staff_update ON public."StockItem";
DROP POLICY IF EXISTS staff_delete ON public."StockItem";
REVOKE ALL ON public."StockItem" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."StockItem" TO ff_owner;
GRANT INSERT ON public."StockItem" TO ff_owner;
GRANT UPDATE ON public."StockItem" TO ff_owner;
GRANT DELETE ON public."StockItem" TO ff_owner;
GRANT SELECT ON public."StockItem" TO ff_manager;
GRANT INSERT ON public."StockItem" TO ff_manager;
GRANT UPDATE ON public."StockItem" TO ff_manager;
GRANT DELETE ON public."StockItem" TO ff_manager;
GRANT SELECT ON public."StockItem" TO ff_custom;
GRANT INSERT ON public."StockItem" TO ff_custom;
GRANT UPDATE ON public."StockItem" TO ff_custom;
GRANT DELETE ON public."StockItem" TO ff_custom;
GRANT SELECT ON public."StockItem" TO ff_caretaker;
GRANT SELECT ON public."StockItem" TO ff_kitchen;
CREATE POLICY staff_read ON public."StockItem" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['stock.read']::text[])));
CREATE POLICY staff_insert ON public."StockItem" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]));
CREATE POLICY staff_update ON public."StockItem" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]));
CREATE POLICY staff_delete ON public."StockItem" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]));

-- ── UnitConversion ──────────────────────────────────────────────
ALTER TABLE public."UnitConversion" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."UnitConversion";
DROP POLICY IF EXISTS guest_read ON public."UnitConversion";
DROP POLICY IF EXISTS public_read ON public."UnitConversion";
DROP POLICY IF EXISTS member_insert ON public."UnitConversion";
DROP POLICY IF EXISTS staff_insert ON public."UnitConversion";
DROP POLICY IF EXISTS staff_update ON public."UnitConversion";
DROP POLICY IF EXISTS staff_delete ON public."UnitConversion";
REVOKE ALL ON public."UnitConversion" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."UnitConversion" TO ff_owner;
GRANT INSERT ON public."UnitConversion" TO ff_owner;
GRANT UPDATE ON public."UnitConversion" TO ff_owner;
GRANT DELETE ON public."UnitConversion" TO ff_owner;
GRANT SELECT ON public."UnitConversion" TO ff_manager;
GRANT INSERT ON public."UnitConversion" TO ff_manager;
GRANT UPDATE ON public."UnitConversion" TO ff_manager;
GRANT DELETE ON public."UnitConversion" TO ff_manager;
GRANT SELECT ON public."UnitConversion" TO ff_custom;
GRANT INSERT ON public."UnitConversion" TO ff_custom;
GRANT UPDATE ON public."UnitConversion" TO ff_custom;
GRANT DELETE ON public."UnitConversion" TO ff_custom;
GRANT SELECT ON public."UnitConversion" TO ff_caretaker;
GRANT SELECT ON public."UnitConversion" TO ff_kitchen;
CREATE POLICY staff_read ON public."UnitConversion" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['stock.read']::text[])));
CREATE POLICY staff_insert ON public."UnitConversion" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]));
CREATE POLICY staff_update ON public."UnitConversion" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]));
CREATE POLICY staff_delete ON public."UnitConversion" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]));

-- ── StockLocation ───────────────────────────────────────────────
ALTER TABLE public."StockLocation" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."StockLocation";
DROP POLICY IF EXISTS guest_read ON public."StockLocation";
DROP POLICY IF EXISTS public_read ON public."StockLocation";
DROP POLICY IF EXISTS member_insert ON public."StockLocation";
DROP POLICY IF EXISTS staff_insert ON public."StockLocation";
DROP POLICY IF EXISTS staff_update ON public."StockLocation";
DROP POLICY IF EXISTS staff_delete ON public."StockLocation";
REVOKE ALL ON public."StockLocation" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."StockLocation" TO ff_owner;
GRANT INSERT ON public."StockLocation" TO ff_owner;
GRANT UPDATE ON public."StockLocation" TO ff_owner;
GRANT DELETE ON public."StockLocation" TO ff_owner;
GRANT SELECT ON public."StockLocation" TO ff_manager;
GRANT INSERT ON public."StockLocation" TO ff_manager;
GRANT UPDATE ON public."StockLocation" TO ff_manager;
GRANT DELETE ON public."StockLocation" TO ff_manager;
GRANT SELECT ON public."StockLocation" TO ff_custom;
GRANT INSERT ON public."StockLocation" TO ff_custom;
GRANT UPDATE ON public."StockLocation" TO ff_custom;
GRANT DELETE ON public."StockLocation" TO ff_custom;
GRANT SELECT ON public."StockLocation" TO ff_caretaker;
GRANT SELECT ON public."StockLocation" TO ff_kitchen;
CREATE POLICY staff_read ON public."StockLocation" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['stock.read']::text[])));
CREATE POLICY staff_insert ON public."StockLocation" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]));
CREATE POLICY staff_update ON public."StockLocation" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]));
CREATE POLICY staff_delete ON public."StockLocation" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]));

-- ── StockLevelRule ──────────────────────────────────────────────
ALTER TABLE public."StockLevelRule" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."StockLevelRule";
DROP POLICY IF EXISTS guest_read ON public."StockLevelRule";
DROP POLICY IF EXISTS public_read ON public."StockLevelRule";
DROP POLICY IF EXISTS member_insert ON public."StockLevelRule";
DROP POLICY IF EXISTS staff_insert ON public."StockLevelRule";
DROP POLICY IF EXISTS staff_update ON public."StockLevelRule";
DROP POLICY IF EXISTS staff_delete ON public."StockLevelRule";
REVOKE ALL ON public."StockLevelRule" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."StockLevelRule" TO ff_owner;
GRANT INSERT ON public."StockLevelRule" TO ff_owner;
GRANT UPDATE ON public."StockLevelRule" TO ff_owner;
GRANT DELETE ON public."StockLevelRule" TO ff_owner;
GRANT SELECT ON public."StockLevelRule" TO ff_manager;
GRANT INSERT ON public."StockLevelRule" TO ff_manager;
GRANT UPDATE ON public."StockLevelRule" TO ff_manager;
GRANT DELETE ON public."StockLevelRule" TO ff_manager;
GRANT SELECT ON public."StockLevelRule" TO ff_custom;
GRANT INSERT ON public."StockLevelRule" TO ff_custom;
GRANT UPDATE ON public."StockLevelRule" TO ff_custom;
GRANT DELETE ON public."StockLevelRule" TO ff_custom;
GRANT SELECT ON public."StockLevelRule" TO ff_caretaker;
GRANT SELECT ON public."StockLevelRule" TO ff_kitchen;
CREATE POLICY staff_read ON public."StockLevelRule" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['stock.read']::text[])));
CREATE POLICY staff_insert ON public."StockLevelRule" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]));
CREATE POLICY staff_update ON public."StockLevelRule" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]));
CREATE POLICY staff_delete ON public."StockLevelRule" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.manage']::text[]));

-- ── StockBatch ──────────────────────────────────────────────────
ALTER TABLE public."StockBatch" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."StockBatch";
DROP POLICY IF EXISTS guest_read ON public."StockBatch";
DROP POLICY IF EXISTS public_read ON public."StockBatch";
DROP POLICY IF EXISTS member_insert ON public."StockBatch";
DROP POLICY IF EXISTS staff_insert ON public."StockBatch";
DROP POLICY IF EXISTS staff_update ON public."StockBatch";
DROP POLICY IF EXISTS staff_delete ON public."StockBatch";
REVOKE ALL ON public."StockBatch" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."StockBatch" TO ff_owner;
GRANT INSERT ON public."StockBatch" TO ff_owner;
GRANT UPDATE ON public."StockBatch" TO ff_owner;
GRANT DELETE ON public."StockBatch" TO ff_owner;
GRANT SELECT ON public."StockBatch" TO ff_manager;
GRANT INSERT ON public."StockBatch" TO ff_manager;
GRANT UPDATE ON public."StockBatch" TO ff_manager;
GRANT DELETE ON public."StockBatch" TO ff_manager;
GRANT SELECT ON public."StockBatch" TO ff_custom;
GRANT INSERT ON public."StockBatch" TO ff_custom;
GRANT UPDATE ON public."StockBatch" TO ff_custom;
GRANT DELETE ON public."StockBatch" TO ff_custom;
GRANT SELECT ON public."StockBatch" TO ff_caretaker;
GRANT SELECT ("id", "organizationId", "propertyId", "stockItemId", "locationId", "receivedAt", "expiresAt", "qtyReceived", "valuationSource", "goodsReceiptLineId", "createdAt", "updatedAt") ON public."StockBatch" TO ff_kitchen;
GRANT INSERT ON public."StockBatch" TO ff_kitchen;
GRANT UPDATE ("id", "organizationId", "propertyId", "stockItemId", "locationId", "receivedAt", "expiresAt", "qtyReceived", "valuationSource", "goodsReceiptLineId", "createdAt", "updatedAt") ON public."StockBatch" TO ff_kitchen;
GRANT DELETE ON public."StockBatch" TO ff_kitchen;
CREATE POLICY staff_read ON public."StockBatch" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['stock.read']::text[])));
CREATE POLICY staff_insert ON public."StockBatch" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));
CREATE POLICY staff_update ON public."StockBatch" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));
CREATE POLICY staff_delete ON public."StockBatch" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));

-- ── StockMovement ───────────────────────────────────────────────
ALTER TABLE public."StockMovement" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."StockMovement";
DROP POLICY IF EXISTS guest_read ON public."StockMovement";
DROP POLICY IF EXISTS public_read ON public."StockMovement";
DROP POLICY IF EXISTS member_insert ON public."StockMovement";
DROP POLICY IF EXISTS staff_insert ON public."StockMovement";
DROP POLICY IF EXISTS staff_update ON public."StockMovement";
DROP POLICY IF EXISTS staff_delete ON public."StockMovement";
REVOKE ALL ON public."StockMovement" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."StockMovement" TO ff_owner;
GRANT INSERT ON public."StockMovement" TO ff_owner;
GRANT SELECT ON public."StockMovement" TO ff_manager;
GRANT INSERT ON public."StockMovement" TO ff_manager;
GRANT SELECT ON public."StockMovement" TO ff_custom;
GRANT INSERT ON public."StockMovement" TO ff_custom;
GRANT SELECT ON public."StockMovement" TO ff_caretaker;
GRANT SELECT ("id", "organizationId", "propertyId", "stockItemId", "locationId", "batchId", "type", "qty", "unitLabel", "baseQty", "costSource", "occurredAt", "mealServiceId", "kitchenOrderId", "goodsReceiptLineId", "workOrderId", "stockCountLineId", "reason", "actorMembershipId", "requestKey", "createdAt", "updatedAt") ON public."StockMovement" TO ff_kitchen;
GRANT INSERT ON public."StockMovement" TO ff_kitchen;
CREATE POLICY staff_read ON public."StockMovement" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['stock.read']::text[])));
CREATE POLICY staff_insert ON public."StockMovement" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));

-- ── StockCount ──────────────────────────────────────────────────
ALTER TABLE public."StockCount" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."StockCount";
DROP POLICY IF EXISTS guest_read ON public."StockCount";
DROP POLICY IF EXISTS public_read ON public."StockCount";
DROP POLICY IF EXISTS member_insert ON public."StockCount";
DROP POLICY IF EXISTS staff_insert ON public."StockCount";
DROP POLICY IF EXISTS staff_update ON public."StockCount";
DROP POLICY IF EXISTS staff_delete ON public."StockCount";
REVOKE ALL ON public."StockCount" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."StockCount" TO ff_owner;
GRANT INSERT ON public."StockCount" TO ff_owner;
GRANT UPDATE ON public."StockCount" TO ff_owner;
GRANT DELETE ON public."StockCount" TO ff_owner;
GRANT SELECT ON public."StockCount" TO ff_manager;
GRANT INSERT ON public."StockCount" TO ff_manager;
GRANT UPDATE ON public."StockCount" TO ff_manager;
GRANT DELETE ON public."StockCount" TO ff_manager;
GRANT SELECT ON public."StockCount" TO ff_custom;
GRANT INSERT ON public."StockCount" TO ff_custom;
GRANT UPDATE ON public."StockCount" TO ff_custom;
GRANT DELETE ON public."StockCount" TO ff_custom;
GRANT SELECT ON public."StockCount" TO ff_caretaker;
GRANT SELECT ON public."StockCount" TO ff_kitchen;
GRANT INSERT ON public."StockCount" TO ff_kitchen;
GRANT UPDATE ON public."StockCount" TO ff_kitchen;
GRANT DELETE ON public."StockCount" TO ff_kitchen;
CREATE POLICY staff_read ON public."StockCount" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['stock.read']::text[])));
CREATE POLICY staff_insert ON public."StockCount" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));
CREATE POLICY staff_update ON public."StockCount" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));
CREATE POLICY staff_delete ON public."StockCount" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));

-- ── StockCountLine ──────────────────────────────────────────────
ALTER TABLE public."StockCountLine" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."StockCountLine";
DROP POLICY IF EXISTS guest_read ON public."StockCountLine";
DROP POLICY IF EXISTS public_read ON public."StockCountLine";
DROP POLICY IF EXISTS member_insert ON public."StockCountLine";
DROP POLICY IF EXISTS staff_insert ON public."StockCountLine";
DROP POLICY IF EXISTS staff_update ON public."StockCountLine";
DROP POLICY IF EXISTS staff_delete ON public."StockCountLine";
REVOKE ALL ON public."StockCountLine" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."StockCountLine" TO ff_owner;
GRANT INSERT ON public."StockCountLine" TO ff_owner;
GRANT UPDATE ON public."StockCountLine" TO ff_owner;
GRANT DELETE ON public."StockCountLine" TO ff_owner;
GRANT SELECT ON public."StockCountLine" TO ff_manager;
GRANT INSERT ON public."StockCountLine" TO ff_manager;
GRANT UPDATE ON public."StockCountLine" TO ff_manager;
GRANT DELETE ON public."StockCountLine" TO ff_manager;
GRANT SELECT ON public."StockCountLine" TO ff_custom;
GRANT INSERT ON public."StockCountLine" TO ff_custom;
GRANT UPDATE ON public."StockCountLine" TO ff_custom;
GRANT DELETE ON public."StockCountLine" TO ff_custom;
GRANT SELECT ON public."StockCountLine" TO ff_caretaker;
GRANT SELECT ON public."StockCountLine" TO ff_kitchen;
GRANT INSERT ON public."StockCountLine" TO ff_kitchen;
GRANT UPDATE ON public."StockCountLine" TO ff_kitchen;
GRANT DELETE ON public."StockCountLine" TO ff_kitchen;
CREATE POLICY staff_read ON public."StockCountLine" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['stock.read']::text[])));
CREATE POLICY staff_insert ON public."StockCountLine" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));
CREATE POLICY staff_update ON public."StockCountLine" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));
CREATE POLICY staff_delete ON public."StockCountLine" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));

-- ── PurchaseOrder ───────────────────────────────────────────────
ALTER TABLE public."PurchaseOrder" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."PurchaseOrder";
DROP POLICY IF EXISTS guest_read ON public."PurchaseOrder";
DROP POLICY IF EXISTS public_read ON public."PurchaseOrder";
DROP POLICY IF EXISTS member_insert ON public."PurchaseOrder";
DROP POLICY IF EXISTS staff_insert ON public."PurchaseOrder";
DROP POLICY IF EXISTS staff_update ON public."PurchaseOrder";
DROP POLICY IF EXISTS staff_delete ON public."PurchaseOrder";
REVOKE ALL ON public."PurchaseOrder" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."PurchaseOrder" TO ff_owner;
GRANT INSERT ON public."PurchaseOrder" TO ff_owner;
GRANT UPDATE ON public."PurchaseOrder" TO ff_owner;
GRANT DELETE ON public."PurchaseOrder" TO ff_owner;
GRANT SELECT ON public."PurchaseOrder" TO ff_manager;
GRANT INSERT ON public."PurchaseOrder" TO ff_manager;
GRANT UPDATE ON public."PurchaseOrder" TO ff_manager;
GRANT DELETE ON public."PurchaseOrder" TO ff_manager;
GRANT SELECT ON public."PurchaseOrder" TO ff_custom;
GRANT INSERT ON public."PurchaseOrder" TO ff_custom;
GRANT UPDATE ON public."PurchaseOrder" TO ff_custom;
GRANT DELETE ON public."PurchaseOrder" TO ff_custom;
GRANT SELECT ON public."PurchaseOrder" TO ff_caretaker;
GRANT SELECT ON public."PurchaseOrder" TO ff_kitchen;
GRANT INSERT ON public."PurchaseOrder" TO ff_kitchen;
GRANT UPDATE ON public."PurchaseOrder" TO ff_kitchen;
GRANT DELETE ON public."PurchaseOrder" TO ff_kitchen;
CREATE POLICY staff_read ON public."PurchaseOrder" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['stock.read']::text[])));
CREATE POLICY staff_insert ON public."PurchaseOrder" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));
CREATE POLICY staff_update ON public."PurchaseOrder" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));
CREATE POLICY staff_delete ON public."PurchaseOrder" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));

-- ── PurchaseOrderLine ───────────────────────────────────────────
ALTER TABLE public."PurchaseOrderLine" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."PurchaseOrderLine";
DROP POLICY IF EXISTS guest_read ON public."PurchaseOrderLine";
DROP POLICY IF EXISTS public_read ON public."PurchaseOrderLine";
DROP POLICY IF EXISTS member_insert ON public."PurchaseOrderLine";
DROP POLICY IF EXISTS staff_insert ON public."PurchaseOrderLine";
DROP POLICY IF EXISTS staff_update ON public."PurchaseOrderLine";
DROP POLICY IF EXISTS staff_delete ON public."PurchaseOrderLine";
REVOKE ALL ON public."PurchaseOrderLine" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."PurchaseOrderLine" TO ff_owner;
GRANT INSERT ON public."PurchaseOrderLine" TO ff_owner;
GRANT UPDATE ON public."PurchaseOrderLine" TO ff_owner;
GRANT DELETE ON public."PurchaseOrderLine" TO ff_owner;
GRANT SELECT ON public."PurchaseOrderLine" TO ff_manager;
GRANT INSERT ON public."PurchaseOrderLine" TO ff_manager;
GRANT UPDATE ON public."PurchaseOrderLine" TO ff_manager;
GRANT DELETE ON public."PurchaseOrderLine" TO ff_manager;
GRANT SELECT ON public."PurchaseOrderLine" TO ff_custom;
GRANT INSERT ON public."PurchaseOrderLine" TO ff_custom;
GRANT UPDATE ON public."PurchaseOrderLine" TO ff_custom;
GRANT DELETE ON public."PurchaseOrderLine" TO ff_custom;
GRANT SELECT ON public."PurchaseOrderLine" TO ff_caretaker;
GRANT SELECT ("id", "organizationId", "propertyId", "purchaseOrderId", "stockItemId", "qty", "unitLabel", "createdAt", "updatedAt") ON public."PurchaseOrderLine" TO ff_kitchen;
GRANT INSERT ON public."PurchaseOrderLine" TO ff_kitchen;
GRANT UPDATE ("id", "organizationId", "propertyId", "purchaseOrderId", "stockItemId", "qty", "unitLabel", "createdAt", "updatedAt") ON public."PurchaseOrderLine" TO ff_kitchen;
GRANT DELETE ON public."PurchaseOrderLine" TO ff_kitchen;
CREATE POLICY staff_read ON public."PurchaseOrderLine" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['stock.read']::text[])));
CREATE POLICY staff_insert ON public."PurchaseOrderLine" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));
CREATE POLICY staff_update ON public."PurchaseOrderLine" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));
CREATE POLICY staff_delete ON public."PurchaseOrderLine" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));

-- ── GoodsReceipt ────────────────────────────────────────────────
ALTER TABLE public."GoodsReceipt" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."GoodsReceipt";
DROP POLICY IF EXISTS guest_read ON public."GoodsReceipt";
DROP POLICY IF EXISTS public_read ON public."GoodsReceipt";
DROP POLICY IF EXISTS member_insert ON public."GoodsReceipt";
DROP POLICY IF EXISTS staff_insert ON public."GoodsReceipt";
DROP POLICY IF EXISTS staff_update ON public."GoodsReceipt";
DROP POLICY IF EXISTS staff_delete ON public."GoodsReceipt";
REVOKE ALL ON public."GoodsReceipt" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."GoodsReceipt" TO ff_owner;
GRANT INSERT ON public."GoodsReceipt" TO ff_owner;
GRANT UPDATE ON public."GoodsReceipt" TO ff_owner;
GRANT DELETE ON public."GoodsReceipt" TO ff_owner;
GRANT SELECT ON public."GoodsReceipt" TO ff_manager;
GRANT INSERT ON public."GoodsReceipt" TO ff_manager;
GRANT UPDATE ON public."GoodsReceipt" TO ff_manager;
GRANT DELETE ON public."GoodsReceipt" TO ff_manager;
GRANT SELECT ON public."GoodsReceipt" TO ff_custom;
GRANT INSERT ON public."GoodsReceipt" TO ff_custom;
GRANT UPDATE ON public."GoodsReceipt" TO ff_custom;
GRANT DELETE ON public."GoodsReceipt" TO ff_custom;
GRANT SELECT ON public."GoodsReceipt" TO ff_caretaker;
GRANT SELECT ON public."GoodsReceipt" TO ff_kitchen;
GRANT INSERT ON public."GoodsReceipt" TO ff_kitchen;
GRANT UPDATE ON public."GoodsReceipt" TO ff_kitchen;
GRANT DELETE ON public."GoodsReceipt" TO ff_kitchen;
CREATE POLICY staff_read ON public."GoodsReceipt" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['stock.read']::text[])));
CREATE POLICY staff_insert ON public."GoodsReceipt" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));
CREATE POLICY staff_update ON public."GoodsReceipt" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));
CREATE POLICY staff_delete ON public."GoodsReceipt" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));

-- ── GoodsReceiptLine ────────────────────────────────────────────
ALTER TABLE public."GoodsReceiptLine" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."GoodsReceiptLine";
DROP POLICY IF EXISTS guest_read ON public."GoodsReceiptLine";
DROP POLICY IF EXISTS public_read ON public."GoodsReceiptLine";
DROP POLICY IF EXISTS member_insert ON public."GoodsReceiptLine";
DROP POLICY IF EXISTS staff_insert ON public."GoodsReceiptLine";
DROP POLICY IF EXISTS staff_update ON public."GoodsReceiptLine";
DROP POLICY IF EXISTS staff_delete ON public."GoodsReceiptLine";
REVOKE ALL ON public."GoodsReceiptLine" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."GoodsReceiptLine" TO ff_owner;
GRANT INSERT ON public."GoodsReceiptLine" TO ff_owner;
GRANT UPDATE ON public."GoodsReceiptLine" TO ff_owner;
GRANT DELETE ON public."GoodsReceiptLine" TO ff_owner;
GRANT SELECT ON public."GoodsReceiptLine" TO ff_manager;
GRANT INSERT ON public."GoodsReceiptLine" TO ff_manager;
GRANT UPDATE ON public."GoodsReceiptLine" TO ff_manager;
GRANT DELETE ON public."GoodsReceiptLine" TO ff_manager;
GRANT SELECT ON public."GoodsReceiptLine" TO ff_custom;
GRANT INSERT ON public."GoodsReceiptLine" TO ff_custom;
GRANT UPDATE ON public."GoodsReceiptLine" TO ff_custom;
GRANT DELETE ON public."GoodsReceiptLine" TO ff_custom;
GRANT SELECT ON public."GoodsReceiptLine" TO ff_caretaker;
GRANT SELECT ("id", "organizationId", "propertyId", "goodsReceiptId", "stockItemId", "qtyOrdered", "qtyReceived", "qtyRejected", "unitLabel", "expiresAt", "createdAt", "updatedAt") ON public."GoodsReceiptLine" TO ff_kitchen;
GRANT INSERT ON public."GoodsReceiptLine" TO ff_kitchen;
GRANT UPDATE ("id", "organizationId", "propertyId", "goodsReceiptId", "stockItemId", "qtyOrdered", "qtyReceived", "qtyRejected", "unitLabel", "expiresAt", "createdAt", "updatedAt") ON public."GoodsReceiptLine" TO ff_kitchen;
GRANT DELETE ON public."GoodsReceiptLine" TO ff_kitchen;
CREATE POLICY staff_read ON public."GoodsReceiptLine" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['stock.read']::text[])));
CREATE POLICY staff_insert ON public."GoodsReceiptLine" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));
CREATE POLICY staff_update ON public."GoodsReceiptLine" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));
CREATE POLICY staff_delete ON public."GoodsReceiptLine" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['stock.work', 'stock.manage']::text[]));

-- ── MenuItem ────────────────────────────────────────────────────
ALTER TABLE public."MenuItem" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."MenuItem";
DROP POLICY IF EXISTS guest_read ON public."MenuItem";
DROP POLICY IF EXISTS public_read ON public."MenuItem";
DROP POLICY IF EXISTS member_insert ON public."MenuItem";
DROP POLICY IF EXISTS staff_insert ON public."MenuItem";
DROP POLICY IF EXISTS staff_update ON public."MenuItem";
DROP POLICY IF EXISTS staff_delete ON public."MenuItem";
REVOKE ALL ON public."MenuItem" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."MenuItem" TO ff_owner;
GRANT INSERT ON public."MenuItem" TO ff_owner;
GRANT UPDATE ON public."MenuItem" TO ff_owner;
GRANT DELETE ON public."MenuItem" TO ff_owner;
GRANT SELECT ON public."MenuItem" TO ff_manager;
GRANT INSERT ON public."MenuItem" TO ff_manager;
GRANT UPDATE ON public."MenuItem" TO ff_manager;
GRANT DELETE ON public."MenuItem" TO ff_manager;
GRANT SELECT ON public."MenuItem" TO ff_custom;
GRANT INSERT ON public."MenuItem" TO ff_custom;
GRANT UPDATE ON public."MenuItem" TO ff_custom;
GRANT DELETE ON public."MenuItem" TO ff_custom;
GRANT SELECT ON public."MenuItem" TO ff_caretaker;
GRANT SELECT ("id", "organizationId", "propertyId", "name", "category", "description", "diet", "allergens", "taxCategory", "isFixedMenu", "isAlaCarte", "isAvailable", "sortOrder", "createdAt", "updatedAt") ON public."MenuItem" TO ff_kitchen;
CREATE POLICY staff_read ON public."MenuItem" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['kitchen.read', 'kitchen.order']::text[])));
CREATE POLICY staff_insert ON public."MenuItem" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]));
CREATE POLICY staff_update ON public."MenuItem" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]));
CREATE POLICY staff_delete ON public."MenuItem" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]));

-- ── Recipe ──────────────────────────────────────────────────────
ALTER TABLE public."Recipe" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Recipe";
DROP POLICY IF EXISTS guest_read ON public."Recipe";
DROP POLICY IF EXISTS public_read ON public."Recipe";
DROP POLICY IF EXISTS member_insert ON public."Recipe";
DROP POLICY IF EXISTS staff_insert ON public."Recipe";
DROP POLICY IF EXISTS staff_update ON public."Recipe";
DROP POLICY IF EXISTS staff_delete ON public."Recipe";
REVOKE ALL ON public."Recipe" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Recipe" TO ff_owner;
GRANT INSERT ON public."Recipe" TO ff_owner;
GRANT UPDATE ON public."Recipe" TO ff_owner;
GRANT DELETE ON public."Recipe" TO ff_owner;
GRANT SELECT ON public."Recipe" TO ff_manager;
GRANT INSERT ON public."Recipe" TO ff_manager;
GRANT UPDATE ON public."Recipe" TO ff_manager;
GRANT DELETE ON public."Recipe" TO ff_manager;
GRANT SELECT ON public."Recipe" TO ff_custom;
GRANT INSERT ON public."Recipe" TO ff_custom;
GRANT UPDATE ON public."Recipe" TO ff_custom;
GRANT DELETE ON public."Recipe" TO ff_custom;
GRANT SELECT ON public."Recipe" TO ff_kitchen;
CREATE POLICY staff_read ON public."Recipe" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['kitchen.read']::text[])));
CREATE POLICY staff_insert ON public."Recipe" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]));
CREATE POLICY staff_update ON public."Recipe" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]));
CREATE POLICY staff_delete ON public."Recipe" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]));

-- ── RecipeLine ──────────────────────────────────────────────────
ALTER TABLE public."RecipeLine" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."RecipeLine";
DROP POLICY IF EXISTS guest_read ON public."RecipeLine";
DROP POLICY IF EXISTS public_read ON public."RecipeLine";
DROP POLICY IF EXISTS member_insert ON public."RecipeLine";
DROP POLICY IF EXISTS staff_insert ON public."RecipeLine";
DROP POLICY IF EXISTS staff_update ON public."RecipeLine";
DROP POLICY IF EXISTS staff_delete ON public."RecipeLine";
REVOKE ALL ON public."RecipeLine" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."RecipeLine" TO ff_owner;
GRANT INSERT ON public."RecipeLine" TO ff_owner;
GRANT UPDATE ON public."RecipeLine" TO ff_owner;
GRANT DELETE ON public."RecipeLine" TO ff_owner;
GRANT SELECT ON public."RecipeLine" TO ff_manager;
GRANT INSERT ON public."RecipeLine" TO ff_manager;
GRANT UPDATE ON public."RecipeLine" TO ff_manager;
GRANT DELETE ON public."RecipeLine" TO ff_manager;
GRANT SELECT ON public."RecipeLine" TO ff_custom;
GRANT INSERT ON public."RecipeLine" TO ff_custom;
GRANT UPDATE ON public."RecipeLine" TO ff_custom;
GRANT DELETE ON public."RecipeLine" TO ff_custom;
GRANT SELECT ON public."RecipeLine" TO ff_kitchen;
CREATE POLICY staff_read ON public."RecipeLine" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['kitchen.read']::text[])));
CREATE POLICY staff_insert ON public."RecipeLine" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]));
CREATE POLICY staff_update ON public."RecipeLine" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]));
CREATE POLICY staff_delete ON public."RecipeLine" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]));

-- ── FixedMenu ───────────────────────────────────────────────────
ALTER TABLE public."FixedMenu" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."FixedMenu";
DROP POLICY IF EXISTS guest_read ON public."FixedMenu";
DROP POLICY IF EXISTS public_read ON public."FixedMenu";
DROP POLICY IF EXISTS member_insert ON public."FixedMenu";
DROP POLICY IF EXISTS staff_insert ON public."FixedMenu";
DROP POLICY IF EXISTS staff_update ON public."FixedMenu";
DROP POLICY IF EXISTS staff_delete ON public."FixedMenu";
REVOKE ALL ON public."FixedMenu" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."FixedMenu" TO ff_owner;
GRANT INSERT ON public."FixedMenu" TO ff_owner;
GRANT UPDATE ON public."FixedMenu" TO ff_owner;
GRANT DELETE ON public."FixedMenu" TO ff_owner;
GRANT SELECT ON public."FixedMenu" TO ff_manager;
GRANT INSERT ON public."FixedMenu" TO ff_manager;
GRANT UPDATE ON public."FixedMenu" TO ff_manager;
GRANT DELETE ON public."FixedMenu" TO ff_manager;
GRANT SELECT ON public."FixedMenu" TO ff_custom;
GRANT INSERT ON public."FixedMenu" TO ff_custom;
GRANT UPDATE ON public."FixedMenu" TO ff_custom;
GRANT DELETE ON public."FixedMenu" TO ff_custom;
GRANT SELECT ON public."FixedMenu" TO ff_kitchen;
CREATE POLICY staff_read ON public."FixedMenu" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['kitchen.read']::text[])));
CREATE POLICY staff_insert ON public."FixedMenu" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]));
CREATE POLICY staff_update ON public."FixedMenu" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]));
CREATE POLICY staff_delete ON public."FixedMenu" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.manage']::text[]));

-- ── MealService ─────────────────────────────────────────────────
ALTER TABLE public."MealService" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."MealService";
DROP POLICY IF EXISTS guest_read ON public."MealService";
DROP POLICY IF EXISTS public_read ON public."MealService";
DROP POLICY IF EXISTS member_insert ON public."MealService";
DROP POLICY IF EXISTS staff_insert ON public."MealService";
DROP POLICY IF EXISTS staff_update ON public."MealService";
DROP POLICY IF EXISTS staff_delete ON public."MealService";
REVOKE ALL ON public."MealService" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."MealService" TO ff_owner;
GRANT INSERT ON public."MealService" TO ff_owner;
GRANT UPDATE ON public."MealService" TO ff_owner;
GRANT DELETE ON public."MealService" TO ff_owner;
GRANT SELECT ON public."MealService" TO ff_manager;
GRANT INSERT ON public."MealService" TO ff_manager;
GRANT UPDATE ON public."MealService" TO ff_manager;
GRANT DELETE ON public."MealService" TO ff_manager;
GRANT SELECT ON public."MealService" TO ff_custom;
GRANT INSERT ON public."MealService" TO ff_custom;
GRANT UPDATE ON public."MealService" TO ff_custom;
GRANT DELETE ON public."MealService" TO ff_custom;
GRANT SELECT ON public."MealService" TO ff_caretaker;
GRANT SELECT ON public."MealService" TO ff_kitchen;
GRANT INSERT ON public."MealService" TO ff_kitchen;
GRANT UPDATE ON public."MealService" TO ff_kitchen;
GRANT DELETE ON public."MealService" TO ff_kitchen;
GRANT SELECT ON public."MealService" TO ff_guest;
CREATE POLICY staff_read ON public."MealService" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['kitchen.read', 'booking.read']::text[])));
CREATE POLICY guest_read ON public."MealService" FOR SELECT TO ff_guest
  USING ("bookingId" IN (SELECT app.guest_booking_ids()));
CREATE POLICY staff_insert ON public."MealService" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.work', 'booking.manage']::text[]));
CREATE POLICY staff_update ON public."MealService" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.work', 'booking.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.work', 'booking.manage']::text[]));
CREATE POLICY staff_delete ON public."MealService" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.work', 'booking.manage']::text[]));

-- ── KitchenOrder ────────────────────────────────────────────────
ALTER TABLE public."KitchenOrder" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."KitchenOrder";
DROP POLICY IF EXISTS guest_read ON public."KitchenOrder";
DROP POLICY IF EXISTS public_read ON public."KitchenOrder";
DROP POLICY IF EXISTS member_insert ON public."KitchenOrder";
DROP POLICY IF EXISTS staff_insert ON public."KitchenOrder";
DROP POLICY IF EXISTS staff_update ON public."KitchenOrder";
DROP POLICY IF EXISTS staff_delete ON public."KitchenOrder";
REVOKE ALL ON public."KitchenOrder" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."KitchenOrder" TO ff_owner;
GRANT INSERT ON public."KitchenOrder" TO ff_owner;
GRANT UPDATE ON public."KitchenOrder" TO ff_owner;
GRANT DELETE ON public."KitchenOrder" TO ff_owner;
GRANT SELECT ON public."KitchenOrder" TO ff_manager;
GRANT INSERT ON public."KitchenOrder" TO ff_manager;
GRANT UPDATE ON public."KitchenOrder" TO ff_manager;
GRANT DELETE ON public."KitchenOrder" TO ff_manager;
GRANT SELECT ON public."KitchenOrder" TO ff_custom;
GRANT INSERT ON public."KitchenOrder" TO ff_custom;
GRANT UPDATE ON public."KitchenOrder" TO ff_custom;
GRANT DELETE ON public."KitchenOrder" TO ff_custom;
GRANT SELECT ON public."KitchenOrder" TO ff_caretaker;
GRANT INSERT ON public."KitchenOrder" TO ff_caretaker;
GRANT UPDATE ON public."KitchenOrder" TO ff_caretaker;
GRANT DELETE ON public."KitchenOrder" TO ff_caretaker;
GRANT SELECT ("id", "organizationId", "propertyId", "bookingId", "unitId", "status", "approvedByGuest", "placedByMembershipId", "notes", "servedAt", "folioLineId", "requestKey", "createdAt", "updatedAt") ON public."KitchenOrder" TO ff_kitchen;
GRANT INSERT ON public."KitchenOrder" TO ff_kitchen;
GRANT UPDATE ("id", "organizationId", "propertyId", "bookingId", "unitId", "status", "approvedByGuest", "placedByMembershipId", "notes", "servedAt", "folioLineId", "requestKey", "createdAt", "updatedAt") ON public."KitchenOrder" TO ff_kitchen;
GRANT DELETE ON public."KitchenOrder" TO ff_kitchen;
GRANT SELECT ON public."KitchenOrder" TO ff_guest;
CREATE POLICY staff_read ON public."KitchenOrder" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['kitchen.read', 'kitchen.order']::text[])));
CREATE POLICY guest_read ON public."KitchenOrder" FOR SELECT TO ff_guest
  USING ("bookingId" IN (SELECT app.guest_booking_ids()));
CREATE POLICY staff_insert ON public."KitchenOrder" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.work', 'kitchen.order']::text[]));
CREATE POLICY staff_update ON public."KitchenOrder" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.work', 'kitchen.order']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.work', 'kitchen.order']::text[]));
CREATE POLICY staff_delete ON public."KitchenOrder" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.work', 'kitchen.order']::text[]));

-- ── KitchenOrderItem ────────────────────────────────────────────
ALTER TABLE public."KitchenOrderItem" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."KitchenOrderItem";
DROP POLICY IF EXISTS guest_read ON public."KitchenOrderItem";
DROP POLICY IF EXISTS public_read ON public."KitchenOrderItem";
DROP POLICY IF EXISTS member_insert ON public."KitchenOrderItem";
DROP POLICY IF EXISTS staff_insert ON public."KitchenOrderItem";
DROP POLICY IF EXISTS staff_update ON public."KitchenOrderItem";
DROP POLICY IF EXISTS staff_delete ON public."KitchenOrderItem";
REVOKE ALL ON public."KitchenOrderItem" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."KitchenOrderItem" TO ff_owner;
GRANT INSERT ON public."KitchenOrderItem" TO ff_owner;
GRANT UPDATE ON public."KitchenOrderItem" TO ff_owner;
GRANT DELETE ON public."KitchenOrderItem" TO ff_owner;
GRANT SELECT ON public."KitchenOrderItem" TO ff_manager;
GRANT INSERT ON public."KitchenOrderItem" TO ff_manager;
GRANT UPDATE ON public."KitchenOrderItem" TO ff_manager;
GRANT DELETE ON public."KitchenOrderItem" TO ff_manager;
GRANT SELECT ON public."KitchenOrderItem" TO ff_custom;
GRANT INSERT ON public."KitchenOrderItem" TO ff_custom;
GRANT UPDATE ON public."KitchenOrderItem" TO ff_custom;
GRANT DELETE ON public."KitchenOrderItem" TO ff_custom;
GRANT SELECT ON public."KitchenOrderItem" TO ff_caretaker;
GRANT INSERT ON public."KitchenOrderItem" TO ff_caretaker;
GRANT UPDATE ON public."KitchenOrderItem" TO ff_caretaker;
GRANT DELETE ON public."KitchenOrderItem" TO ff_caretaker;
GRANT SELECT ("id", "organizationId", "propertyId", "orderId", "menuItemId", "recipeId", "quantity", "wastedQty", "notes", "createdAt", "updatedAt") ON public."KitchenOrderItem" TO ff_kitchen;
GRANT INSERT ON public."KitchenOrderItem" TO ff_kitchen;
GRANT UPDATE ("id", "organizationId", "propertyId", "orderId", "menuItemId", "recipeId", "quantity", "wastedQty", "notes", "createdAt", "updatedAt") ON public."KitchenOrderItem" TO ff_kitchen;
GRANT DELETE ON public."KitchenOrderItem" TO ff_kitchen;
GRANT SELECT ON public."KitchenOrderItem" TO ff_guest;
CREATE POLICY staff_read ON public."KitchenOrderItem" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['kitchen.read', 'kitchen.order']::text[])));
CREATE POLICY guest_read ON public."KitchenOrderItem" FOR SELECT TO ff_guest
  USING ("orderId" IN (SELECT app.guest_kitchen_order_ids()));
CREATE POLICY staff_insert ON public."KitchenOrderItem" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.work', 'kitchen.order']::text[]));
CREATE POLICY staff_update ON public."KitchenOrderItem" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.work', 'kitchen.order']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.work', 'kitchen.order']::text[]));
CREATE POLICY staff_delete ON public."KitchenOrderItem" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['kitchen.work', 'kitchen.order']::text[]));

-- ── Vendor ──────────────────────────────────────────────────────
ALTER TABLE public."Vendor" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Vendor";
DROP POLICY IF EXISTS guest_read ON public."Vendor";
DROP POLICY IF EXISTS public_read ON public."Vendor";
DROP POLICY IF EXISTS member_insert ON public."Vendor";
DROP POLICY IF EXISTS staff_insert ON public."Vendor";
DROP POLICY IF EXISTS staff_update ON public."Vendor";
DROP POLICY IF EXISTS staff_delete ON public."Vendor";
REVOKE ALL ON public."Vendor" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Vendor" TO ff_owner;
GRANT INSERT ON public."Vendor" TO ff_owner;
GRANT UPDATE ON public."Vendor" TO ff_owner;
GRANT DELETE ON public."Vendor" TO ff_owner;
GRANT SELECT ON public."Vendor" TO ff_manager;
GRANT INSERT ON public."Vendor" TO ff_manager;
GRANT UPDATE ON public."Vendor" TO ff_manager;
GRANT DELETE ON public."Vendor" TO ff_manager;
GRANT SELECT ON public."Vendor" TO ff_custom;
GRANT INSERT ON public."Vendor" TO ff_custom;
GRANT UPDATE ON public."Vendor" TO ff_custom;
GRANT DELETE ON public."Vendor" TO ff_custom;
GRANT SELECT ON public."Vendor" TO ff_caretaker;
GRANT SELECT ON public."Vendor" TO ff_kitchen;
CREATE POLICY staff_read ON public."Vendor" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['expense.submit']::text[])));
CREATE POLICY staff_insert ON public."Vendor" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['expense.approve', 'books.manage']::text[]));
CREATE POLICY staff_update ON public."Vendor" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['expense.approve', 'books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['expense.approve', 'books.manage']::text[]));
CREATE POLICY staff_delete ON public."Vendor" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['expense.approve', 'books.manage']::text[]));

-- ── LedgerAccount ───────────────────────────────────────────────
ALTER TABLE public."LedgerAccount" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."LedgerAccount";
DROP POLICY IF EXISTS guest_read ON public."LedgerAccount";
DROP POLICY IF EXISTS public_read ON public."LedgerAccount";
DROP POLICY IF EXISTS member_insert ON public."LedgerAccount";
DROP POLICY IF EXISTS staff_insert ON public."LedgerAccount";
DROP POLICY IF EXISTS staff_update ON public."LedgerAccount";
DROP POLICY IF EXISTS staff_delete ON public."LedgerAccount";
REVOKE ALL ON public."LedgerAccount" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."LedgerAccount" TO ff_owner;
GRANT INSERT ON public."LedgerAccount" TO ff_owner;
GRANT UPDATE ON public."LedgerAccount" TO ff_owner;
GRANT DELETE ON public."LedgerAccount" TO ff_owner;
GRANT SELECT ON public."LedgerAccount" TO ff_manager;
GRANT SELECT ON public."LedgerAccount" TO ff_custom;
GRANT SELECT ON public."LedgerAccount" TO ff_caretaker;
CREATE POLICY staff_read ON public."LedgerAccount" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read', 'books.statements']::text[]) OR (app.has_perm("organizationId", 'cash.own') AND "custodianMembershipId" = app.membership_id("organizationId"))));
CREATE POLICY staff_insert ON public."LedgerAccount" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_update ON public."LedgerAccount" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_delete ON public."LedgerAccount" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── JournalEntry ────────────────────────────────────────────────
ALTER TABLE public."JournalEntry" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."JournalEntry";
DROP POLICY IF EXISTS guest_read ON public."JournalEntry";
DROP POLICY IF EXISTS public_read ON public."JournalEntry";
DROP POLICY IF EXISTS member_insert ON public."JournalEntry";
DROP POLICY IF EXISTS staff_insert ON public."JournalEntry";
DROP POLICY IF EXISTS staff_update ON public."JournalEntry";
DROP POLICY IF EXISTS staff_delete ON public."JournalEntry";
REVOKE ALL ON public."JournalEntry" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."JournalEntry" TO ff_owner;
GRANT INSERT ON public."JournalEntry" TO ff_owner;
GRANT SELECT ON public."JournalEntry" TO ff_manager;
GRANT SELECT ON public."JournalEntry" TO ff_custom;
CREATE POLICY staff_read ON public."JournalEntry" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read', 'books.statements']::text[])));
CREATE POLICY staff_insert ON public."JournalEntry" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── JournalLine ─────────────────────────────────────────────────
ALTER TABLE public."JournalLine" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."JournalLine";
DROP POLICY IF EXISTS guest_read ON public."JournalLine";
DROP POLICY IF EXISTS public_read ON public."JournalLine";
DROP POLICY IF EXISTS member_insert ON public."JournalLine";
DROP POLICY IF EXISTS staff_insert ON public."JournalLine";
DROP POLICY IF EXISTS staff_update ON public."JournalLine";
DROP POLICY IF EXISTS staff_delete ON public."JournalLine";
REVOKE ALL ON public."JournalLine" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."JournalLine" TO ff_owner;
GRANT INSERT ON public."JournalLine" TO ff_owner;
GRANT SELECT ON public."JournalLine" TO ff_manager;
GRANT SELECT ON public."JournalLine" TO ff_custom;
CREATE POLICY staff_read ON public."JournalLine" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read']::text[]) OR (app.has_perm("organizationId", 'books.statements') AND "accountId" IN (SELECT la."id" FROM "LedgerAccount" la WHERE la."type" IN ('ASSET', 'LIABILITY')))));
CREATE POLICY staff_insert ON public."JournalLine" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── FiscalPeriod ────────────────────────────────────────────────
ALTER TABLE public."FiscalPeriod" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."FiscalPeriod";
DROP POLICY IF EXISTS guest_read ON public."FiscalPeriod";
DROP POLICY IF EXISTS public_read ON public."FiscalPeriod";
DROP POLICY IF EXISTS member_insert ON public."FiscalPeriod";
DROP POLICY IF EXISTS staff_insert ON public."FiscalPeriod";
DROP POLICY IF EXISTS staff_update ON public."FiscalPeriod";
DROP POLICY IF EXISTS staff_delete ON public."FiscalPeriod";
REVOKE ALL ON public."FiscalPeriod" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."FiscalPeriod" TO ff_owner;
GRANT INSERT ON public."FiscalPeriod" TO ff_owner;
GRANT UPDATE ON public."FiscalPeriod" TO ff_owner;
GRANT DELETE ON public."FiscalPeriod" TO ff_owner;
CREATE POLICY staff_read ON public."FiscalPeriod" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read']::text[])));
CREATE POLICY staff_insert ON public."FiscalPeriod" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_update ON public."FiscalPeriod" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_delete ON public."FiscalPeriod" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── AllocationRule ──────────────────────────────────────────────
ALTER TABLE public."AllocationRule" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."AllocationRule";
DROP POLICY IF EXISTS guest_read ON public."AllocationRule";
DROP POLICY IF EXISTS public_read ON public."AllocationRule";
DROP POLICY IF EXISTS member_insert ON public."AllocationRule";
DROP POLICY IF EXISTS staff_insert ON public."AllocationRule";
DROP POLICY IF EXISTS staff_update ON public."AllocationRule";
DROP POLICY IF EXISTS staff_delete ON public."AllocationRule";
REVOKE ALL ON public."AllocationRule" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."AllocationRule" TO ff_owner;
GRANT INSERT ON public."AllocationRule" TO ff_owner;
GRANT UPDATE ON public."AllocationRule" TO ff_owner;
GRANT DELETE ON public."AllocationRule" TO ff_owner;
CREATE POLICY staff_read ON public."AllocationRule" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read']::text[])));
CREATE POLICY staff_insert ON public."AllocationRule" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_update ON public."AllocationRule" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_delete ON public."AllocationRule" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── Expense ─────────────────────────────────────────────────────
ALTER TABLE public."Expense" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Expense";
DROP POLICY IF EXISTS guest_read ON public."Expense";
DROP POLICY IF EXISTS public_read ON public."Expense";
DROP POLICY IF EXISTS member_insert ON public."Expense";
DROP POLICY IF EXISTS staff_insert ON public."Expense";
DROP POLICY IF EXISTS staff_update ON public."Expense";
DROP POLICY IF EXISTS staff_delete ON public."Expense";
REVOKE ALL ON public."Expense" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Expense" TO ff_owner;
GRANT INSERT ON public."Expense" TO ff_owner;
GRANT UPDATE ON public."Expense" TO ff_owner;
GRANT DELETE ON public."Expense" TO ff_owner;
GRANT SELECT ON public."Expense" TO ff_manager;
GRANT INSERT ON public."Expense" TO ff_manager;
GRANT UPDATE ON public."Expense" TO ff_manager;
GRANT DELETE ON public."Expense" TO ff_manager;
GRANT SELECT ON public."Expense" TO ff_custom;
GRANT INSERT ON public."Expense" TO ff_custom;
GRANT UPDATE ON public."Expense" TO ff_custom;
GRANT DELETE ON public."Expense" TO ff_custom;
GRANT SELECT ON public."Expense" TO ff_caretaker;
GRANT INSERT ON public."Expense" TO ff_caretaker;
GRANT UPDATE ON public."Expense" TO ff_caretaker;
GRANT DELETE ON public."Expense" TO ff_caretaker;
GRANT SELECT ("id", "organizationId", "legalEntityId", "propertyId", "unitId", "vendorId", "categoryAccountId", "status", "description", "billRef", "incurredAt", "dueDate", "fundingSource", "fundingAccountId", "spentByMembershipId", "approvedByMembershipId", "approvedAt", "receiptMediaIds", "missingReceiptReason", "taskId", "workOrderId", "occurrenceId", "allocationRuleId", "requestKey", "journalEntryId", "createdAt", "updatedAt") ON public."Expense" TO ff_kitchen;
GRANT INSERT ON public."Expense" TO ff_kitchen;
GRANT UPDATE ("id", "organizationId", "legalEntityId", "propertyId", "unitId", "vendorId", "categoryAccountId", "status", "description", "billRef", "incurredAt", "dueDate", "fundingSource", "fundingAccountId", "spentByMembershipId", "approvedByMembershipId", "approvedAt", "receiptMediaIds", "missingReceiptReason", "taskId", "workOrderId", "occurrenceId", "allocationRuleId", "requestKey", "journalEntryId", "createdAt", "updatedAt") ON public."Expense" TO ff_kitchen;
GRANT DELETE ON public."Expense" TO ff_kitchen;
CREATE POLICY staff_read ON public."Expense" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['expense.read']::text[]) OR (app.has_perm("organizationId", 'expense.submit') AND "spentByMembershipId" = app.membership_id("organizationId"))));
CREATE POLICY staff_insert ON public."Expense" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['expense.submit', 'expense.approve']::text[]));
CREATE POLICY staff_update ON public."Expense" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['expense.submit', 'expense.approve']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['expense.submit', 'expense.approve']::text[]));
CREATE POLICY staff_delete ON public."Expense" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['expense.submit', 'expense.approve']::text[]));

-- ── ExpenseAllocation ───────────────────────────────────────────
ALTER TABLE public."ExpenseAllocation" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ExpenseAllocation";
DROP POLICY IF EXISTS guest_read ON public."ExpenseAllocation";
DROP POLICY IF EXISTS public_read ON public."ExpenseAllocation";
DROP POLICY IF EXISTS member_insert ON public."ExpenseAllocation";
DROP POLICY IF EXISTS staff_insert ON public."ExpenseAllocation";
DROP POLICY IF EXISTS staff_update ON public."ExpenseAllocation";
DROP POLICY IF EXISTS staff_delete ON public."ExpenseAllocation";
REVOKE ALL ON public."ExpenseAllocation" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ExpenseAllocation" TO ff_owner;
GRANT INSERT ON public."ExpenseAllocation" TO ff_owner;
GRANT UPDATE ON public."ExpenseAllocation" TO ff_owner;
GRANT DELETE ON public."ExpenseAllocation" TO ff_owner;
GRANT SELECT ON public."ExpenseAllocation" TO ff_manager;
GRANT INSERT ON public."ExpenseAllocation" TO ff_manager;
GRANT UPDATE ON public."ExpenseAllocation" TO ff_manager;
GRANT DELETE ON public."ExpenseAllocation" TO ff_manager;
GRANT SELECT ON public."ExpenseAllocation" TO ff_custom;
GRANT INSERT ON public."ExpenseAllocation" TO ff_custom;
GRANT UPDATE ON public."ExpenseAllocation" TO ff_custom;
GRANT DELETE ON public."ExpenseAllocation" TO ff_custom;
CREATE POLICY staff_read ON public."ExpenseAllocation" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['expense.read']::text[])));
CREATE POLICY staff_insert ON public."ExpenseAllocation" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['expense.approve']::text[]));
CREATE POLICY staff_update ON public."ExpenseAllocation" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['expense.approve']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['expense.approve']::text[]));
CREATE POLICY staff_delete ON public."ExpenseAllocation" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['expense.approve']::text[]));

-- ── RecurringExpenseTemplate ────────────────────────────────────
ALTER TABLE public."RecurringExpenseTemplate" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."RecurringExpenseTemplate";
DROP POLICY IF EXISTS guest_read ON public."RecurringExpenseTemplate";
DROP POLICY IF EXISTS public_read ON public."RecurringExpenseTemplate";
DROP POLICY IF EXISTS member_insert ON public."RecurringExpenseTemplate";
DROP POLICY IF EXISTS staff_insert ON public."RecurringExpenseTemplate";
DROP POLICY IF EXISTS staff_update ON public."RecurringExpenseTemplate";
DROP POLICY IF EXISTS staff_delete ON public."RecurringExpenseTemplate";
REVOKE ALL ON public."RecurringExpenseTemplate" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."RecurringExpenseTemplate" TO ff_owner;
GRANT INSERT ON public."RecurringExpenseTemplate" TO ff_owner;
GRANT UPDATE ON public."RecurringExpenseTemplate" TO ff_owner;
GRANT DELETE ON public."RecurringExpenseTemplate" TO ff_owner;
CREATE POLICY staff_read ON public."RecurringExpenseTemplate" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read']::text[])));
CREATE POLICY staff_insert ON public."RecurringExpenseTemplate" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_update ON public."RecurringExpenseTemplate" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_delete ON public."RecurringExpenseTemplate" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── RecurringOccurrence ─────────────────────────────────────────
ALTER TABLE public."RecurringOccurrence" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."RecurringOccurrence";
DROP POLICY IF EXISTS guest_read ON public."RecurringOccurrence";
DROP POLICY IF EXISTS public_read ON public."RecurringOccurrence";
DROP POLICY IF EXISTS member_insert ON public."RecurringOccurrence";
DROP POLICY IF EXISTS staff_insert ON public."RecurringOccurrence";
DROP POLICY IF EXISTS staff_update ON public."RecurringOccurrence";
DROP POLICY IF EXISTS staff_delete ON public."RecurringOccurrence";
REVOKE ALL ON public."RecurringOccurrence" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."RecurringOccurrence" TO ff_owner;
GRANT INSERT ON public."RecurringOccurrence" TO ff_owner;
GRANT UPDATE ON public."RecurringOccurrence" TO ff_owner;
GRANT DELETE ON public."RecurringOccurrence" TO ff_owner;
CREATE POLICY staff_read ON public."RecurringOccurrence" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read']::text[])));
CREATE POLICY staff_insert ON public."RecurringOccurrence" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_update ON public."RecurringOccurrence" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_delete ON public."RecurringOccurrence" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── Disbursement ────────────────────────────────────────────────
ALTER TABLE public."Disbursement" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Disbursement";
DROP POLICY IF EXISTS guest_read ON public."Disbursement";
DROP POLICY IF EXISTS public_read ON public."Disbursement";
DROP POLICY IF EXISTS member_insert ON public."Disbursement";
DROP POLICY IF EXISTS staff_insert ON public."Disbursement";
DROP POLICY IF EXISTS staff_update ON public."Disbursement";
DROP POLICY IF EXISTS staff_delete ON public."Disbursement";
REVOKE ALL ON public."Disbursement" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Disbursement" TO ff_owner;
GRANT INSERT ON public."Disbursement" TO ff_owner;
GRANT UPDATE ON public."Disbursement" TO ff_owner;
GRANT DELETE ON public."Disbursement" TO ff_owner;
CREATE POLICY staff_read ON public."Disbursement" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read']::text[])));
CREATE POLICY staff_insert ON public."Disbursement" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_update ON public."Disbursement" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_delete ON public."Disbursement" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── CashHandover ────────────────────────────────────────────────
ALTER TABLE public."CashHandover" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."CashHandover";
DROP POLICY IF EXISTS guest_read ON public."CashHandover";
DROP POLICY IF EXISTS public_read ON public."CashHandover";
DROP POLICY IF EXISTS member_insert ON public."CashHandover";
DROP POLICY IF EXISTS staff_insert ON public."CashHandover";
DROP POLICY IF EXISTS staff_update ON public."CashHandover";
DROP POLICY IF EXISTS staff_delete ON public."CashHandover";
REVOKE ALL ON public."CashHandover" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."CashHandover" TO ff_owner;
GRANT INSERT ON public."CashHandover" TO ff_owner;
GRANT UPDATE ON public."CashHandover" TO ff_owner;
GRANT DELETE ON public."CashHandover" TO ff_owner;
GRANT SELECT ON public."CashHandover" TO ff_manager;
GRANT INSERT ON public."CashHandover" TO ff_manager;
GRANT UPDATE ON public."CashHandover" TO ff_manager;
GRANT DELETE ON public."CashHandover" TO ff_manager;
GRANT SELECT ON public."CashHandover" TO ff_custom;
GRANT INSERT ON public."CashHandover" TO ff_custom;
GRANT UPDATE ON public."CashHandover" TO ff_custom;
GRANT DELETE ON public."CashHandover" TO ff_custom;
GRANT SELECT ON public."CashHandover" TO ff_caretaker;
GRANT INSERT ON public."CashHandover" TO ff_caretaker;
GRANT UPDATE ON public."CashHandover" TO ff_caretaker;
GRANT DELETE ON public."CashHandover" TO ff_caretaker;
CREATE POLICY staff_read ON public."CashHandover" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read']::text[]) OR (app.has_perm("organizationId", 'cash.own') AND (app.membership_id("organizationId") IN ("initiatedByMembershipId", "acknowledgedByMembershipId")))));
CREATE POLICY staff_insert ON public."CashHandover" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['cash.own', 'cash.handover.ack']::text[]));
CREATE POLICY staff_update ON public."CashHandover" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['cash.own', 'cash.handover.ack']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['cash.own', 'cash.handover.ack']::text[]));
CREATE POLICY staff_delete ON public."CashHandover" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['cash.own', 'cash.handover.ack']::text[]));

-- ── Transfer ────────────────────────────────────────────────────
ALTER TABLE public."Transfer" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Transfer";
DROP POLICY IF EXISTS guest_read ON public."Transfer";
DROP POLICY IF EXISTS public_read ON public."Transfer";
DROP POLICY IF EXISTS member_insert ON public."Transfer";
DROP POLICY IF EXISTS staff_insert ON public."Transfer";
DROP POLICY IF EXISTS staff_update ON public."Transfer";
DROP POLICY IF EXISTS staff_delete ON public."Transfer";
REVOKE ALL ON public."Transfer" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Transfer" TO ff_owner;
GRANT INSERT ON public."Transfer" TO ff_owner;
GRANT UPDATE ON public."Transfer" TO ff_owner;
GRANT DELETE ON public."Transfer" TO ff_owner;
GRANT SELECT ON public."Transfer" TO ff_manager;
GRANT SELECT ON public."Transfer" TO ff_custom;
CREATE POLICY staff_read ON public."Transfer" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read', 'books.statements']::text[])));
CREATE POLICY staff_insert ON public."Transfer" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_update ON public."Transfer" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_delete ON public."Transfer" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── BankStatementImport ─────────────────────────────────────────
ALTER TABLE public."BankStatementImport" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."BankStatementImport";
DROP POLICY IF EXISTS guest_read ON public."BankStatementImport";
DROP POLICY IF EXISTS public_read ON public."BankStatementImport";
DROP POLICY IF EXISTS member_insert ON public."BankStatementImport";
DROP POLICY IF EXISTS staff_insert ON public."BankStatementImport";
DROP POLICY IF EXISTS staff_update ON public."BankStatementImport";
DROP POLICY IF EXISTS staff_delete ON public."BankStatementImport";
REVOKE ALL ON public."BankStatementImport" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."BankStatementImport" TO ff_owner;
GRANT INSERT ON public."BankStatementImport" TO ff_owner;
GRANT UPDATE ON public."BankStatementImport" TO ff_owner;
GRANT DELETE ON public."BankStatementImport" TO ff_owner;
CREATE POLICY staff_read ON public."BankStatementImport" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read']::text[])));
CREATE POLICY staff_insert ON public."BankStatementImport" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_update ON public."BankStatementImport" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_delete ON public."BankStatementImport" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── BankStatementLine ───────────────────────────────────────────
ALTER TABLE public."BankStatementLine" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."BankStatementLine";
DROP POLICY IF EXISTS guest_read ON public."BankStatementLine";
DROP POLICY IF EXISTS public_read ON public."BankStatementLine";
DROP POLICY IF EXISTS member_insert ON public."BankStatementLine";
DROP POLICY IF EXISTS staff_insert ON public."BankStatementLine";
DROP POLICY IF EXISTS staff_update ON public."BankStatementLine";
DROP POLICY IF EXISTS staff_delete ON public."BankStatementLine";
REVOKE ALL ON public."BankStatementLine" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."BankStatementLine" TO ff_owner;
GRANT INSERT ON public."BankStatementLine" TO ff_owner;
GRANT UPDATE ON public."BankStatementLine" TO ff_owner;
GRANT DELETE ON public."BankStatementLine" TO ff_owner;
CREATE POLICY staff_read ON public."BankStatementLine" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read']::text[])));
CREATE POLICY staff_insert ON public."BankStatementLine" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_update ON public."BankStatementLine" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_delete ON public."BankStatementLine" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── ReconciliationMatch ─────────────────────────────────────────
ALTER TABLE public."ReconciliationMatch" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ReconciliationMatch";
DROP POLICY IF EXISTS guest_read ON public."ReconciliationMatch";
DROP POLICY IF EXISTS public_read ON public."ReconciliationMatch";
DROP POLICY IF EXISTS member_insert ON public."ReconciliationMatch";
DROP POLICY IF EXISTS staff_insert ON public."ReconciliationMatch";
DROP POLICY IF EXISTS staff_update ON public."ReconciliationMatch";
DROP POLICY IF EXISTS staff_delete ON public."ReconciliationMatch";
REVOKE ALL ON public."ReconciliationMatch" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ReconciliationMatch" TO ff_owner;
GRANT INSERT ON public."ReconciliationMatch" TO ff_owner;
GRANT UPDATE ON public."ReconciliationMatch" TO ff_owner;
GRANT DELETE ON public."ReconciliationMatch" TO ff_owner;
CREATE POLICY staff_read ON public."ReconciliationMatch" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read']::text[])));
CREATE POLICY staff_insert ON public."ReconciliationMatch" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_update ON public."ReconciliationMatch" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));
CREATE POLICY staff_delete ON public."ReconciliationMatch" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['books.manage']::text[]));

-- ── StaffProfile ────────────────────────────────────────────────
ALTER TABLE public."StaffProfile" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."StaffProfile";
DROP POLICY IF EXISTS guest_read ON public."StaffProfile";
DROP POLICY IF EXISTS public_read ON public."StaffProfile";
DROP POLICY IF EXISTS member_insert ON public."StaffProfile";
DROP POLICY IF EXISTS staff_insert ON public."StaffProfile";
DROP POLICY IF EXISTS staff_update ON public."StaffProfile";
DROP POLICY IF EXISTS staff_delete ON public."StaffProfile";
REVOKE ALL ON public."StaffProfile" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."StaffProfile" TO ff_owner;
GRANT INSERT ON public."StaffProfile" TO ff_owner;
GRANT UPDATE ON public."StaffProfile" TO ff_owner;
GRANT DELETE ON public."StaffProfile" TO ff_owner;
CREATE POLICY staff_read ON public."StaffProfile" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['payroll.read']::text[])));
CREATE POLICY staff_insert ON public."StaffProfile" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payroll.manage']::text[]));
CREATE POLICY staff_update ON public."StaffProfile" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payroll.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payroll.manage']::text[]));
CREATE POLICY staff_delete ON public."StaffProfile" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payroll.manage']::text[]));

-- ── Shift ───────────────────────────────────────────────────────
ALTER TABLE public."Shift" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Shift";
DROP POLICY IF EXISTS guest_read ON public."Shift";
DROP POLICY IF EXISTS public_read ON public."Shift";
DROP POLICY IF EXISTS member_insert ON public."Shift";
DROP POLICY IF EXISTS staff_insert ON public."Shift";
DROP POLICY IF EXISTS staff_update ON public."Shift";
DROP POLICY IF EXISTS staff_delete ON public."Shift";
REVOKE ALL ON public."Shift" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Shift" TO ff_owner;
GRANT INSERT ON public."Shift" TO ff_owner;
GRANT UPDATE ON public."Shift" TO ff_owner;
GRANT DELETE ON public."Shift" TO ff_owner;
GRANT SELECT ON public."Shift" TO ff_manager;
GRANT INSERT ON public."Shift" TO ff_manager;
GRANT UPDATE ON public."Shift" TO ff_manager;
GRANT DELETE ON public."Shift" TO ff_manager;
GRANT SELECT ON public."Shift" TO ff_custom;
GRANT INSERT ON public."Shift" TO ff_custom;
GRANT UPDATE ON public."Shift" TO ff_custom;
GRANT DELETE ON public."Shift" TO ff_custom;
GRANT SELECT ON public."Shift" TO ff_caretaker;
GRANT SELECT ON public."Shift" TO ff_kitchen;
CREATE POLICY staff_read ON public."Shift" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['people.review']::text[]) OR (app.has_perm("organizationId", 'people.self') AND "membershipId" = app.membership_id("organizationId"))));
CREATE POLICY staff_insert ON public."Shift" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.review']::text[]));
CREATE POLICY staff_update ON public."Shift" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.review']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.review']::text[]));
CREATE POLICY staff_delete ON public."Shift" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.review']::text[]));

-- ── OnsiteChallenge ─────────────────────────────────────────────
ALTER TABLE public."OnsiteChallenge" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."OnsiteChallenge";
DROP POLICY IF EXISTS guest_read ON public."OnsiteChallenge";
DROP POLICY IF EXISTS public_read ON public."OnsiteChallenge";
DROP POLICY IF EXISTS member_insert ON public."OnsiteChallenge";
DROP POLICY IF EXISTS staff_insert ON public."OnsiteChallenge";
DROP POLICY IF EXISTS staff_update ON public."OnsiteChallenge";
DROP POLICY IF EXISTS staff_delete ON public."OnsiteChallenge";
REVOKE ALL ON public."OnsiteChallenge" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."OnsiteChallenge" TO ff_owner;
GRANT INSERT ON public."OnsiteChallenge" TO ff_owner;
GRANT UPDATE ON public."OnsiteChallenge" TO ff_owner;
GRANT DELETE ON public."OnsiteChallenge" TO ff_owner;
GRANT SELECT ON public."OnsiteChallenge" TO ff_manager;
GRANT INSERT ON public."OnsiteChallenge" TO ff_manager;
GRANT UPDATE ON public."OnsiteChallenge" TO ff_manager;
GRANT DELETE ON public."OnsiteChallenge" TO ff_manager;
GRANT SELECT ON public."OnsiteChallenge" TO ff_custom;
GRANT INSERT ON public."OnsiteChallenge" TO ff_custom;
GRANT UPDATE ON public."OnsiteChallenge" TO ff_custom;
GRANT DELETE ON public."OnsiteChallenge" TO ff_custom;
GRANT SELECT ON public."OnsiteChallenge" TO ff_caretaker;
GRANT SELECT ON public."OnsiteChallenge" TO ff_kitchen;
CREATE POLICY staff_read ON public."OnsiteChallenge" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['people.self']::text[])));
CREATE POLICY staff_insert ON public."OnsiteChallenge" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.review']::text[]));
CREATE POLICY staff_update ON public."OnsiteChallenge" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.review']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.review']::text[]));
CREATE POLICY staff_delete ON public."OnsiteChallenge" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.review']::text[]));

-- ── AttendanceEvent ─────────────────────────────────────────────
ALTER TABLE public."AttendanceEvent" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."AttendanceEvent";
DROP POLICY IF EXISTS guest_read ON public."AttendanceEvent";
DROP POLICY IF EXISTS public_read ON public."AttendanceEvent";
DROP POLICY IF EXISTS member_insert ON public."AttendanceEvent";
DROP POLICY IF EXISTS staff_insert ON public."AttendanceEvent";
DROP POLICY IF EXISTS staff_update ON public."AttendanceEvent";
DROP POLICY IF EXISTS staff_delete ON public."AttendanceEvent";
REVOKE ALL ON public."AttendanceEvent" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."AttendanceEvent" TO ff_owner;
GRANT INSERT ON public."AttendanceEvent" TO ff_owner;
GRANT UPDATE ON public."AttendanceEvent" TO ff_owner;
GRANT DELETE ON public."AttendanceEvent" TO ff_owner;
GRANT SELECT ON public."AttendanceEvent" TO ff_manager;
GRANT INSERT ON public."AttendanceEvent" TO ff_manager;
GRANT UPDATE ON public."AttendanceEvent" TO ff_manager;
GRANT DELETE ON public."AttendanceEvent" TO ff_manager;
GRANT SELECT ON public."AttendanceEvent" TO ff_custom;
GRANT INSERT ON public."AttendanceEvent" TO ff_custom;
GRANT UPDATE ON public."AttendanceEvent" TO ff_custom;
GRANT DELETE ON public."AttendanceEvent" TO ff_custom;
GRANT SELECT ON public."AttendanceEvent" TO ff_caretaker;
GRANT INSERT ON public."AttendanceEvent" TO ff_caretaker;
GRANT UPDATE ON public."AttendanceEvent" TO ff_caretaker;
GRANT DELETE ON public."AttendanceEvent" TO ff_caretaker;
GRANT SELECT ON public."AttendanceEvent" TO ff_kitchen;
GRANT INSERT ON public."AttendanceEvent" TO ff_kitchen;
GRANT UPDATE ON public."AttendanceEvent" TO ff_kitchen;
GRANT DELETE ON public."AttendanceEvent" TO ff_kitchen;
CREATE POLICY staff_read ON public."AttendanceEvent" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['people.review']::text[]) OR (app.has_perm("organizationId", 'people.self') AND "membershipId" = app.membership_id("organizationId"))));
CREATE POLICY staff_insert ON public."AttendanceEvent" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.self', 'people.review']::text[]));
CREATE POLICY staff_update ON public."AttendanceEvent" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.self', 'people.review']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.self', 'people.review']::text[]));
CREATE POLICY staff_delete ON public."AttendanceEvent" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.self', 'people.review']::text[]));

-- ── StaffRequest ────────────────────────────────────────────────
ALTER TABLE public."StaffRequest" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."StaffRequest";
DROP POLICY IF EXISTS guest_read ON public."StaffRequest";
DROP POLICY IF EXISTS public_read ON public."StaffRequest";
DROP POLICY IF EXISTS member_insert ON public."StaffRequest";
DROP POLICY IF EXISTS staff_insert ON public."StaffRequest";
DROP POLICY IF EXISTS staff_update ON public."StaffRequest";
DROP POLICY IF EXISTS staff_delete ON public."StaffRequest";
REVOKE ALL ON public."StaffRequest" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."StaffRequest" TO ff_owner;
GRANT INSERT ON public."StaffRequest" TO ff_owner;
GRANT UPDATE ON public."StaffRequest" TO ff_owner;
GRANT DELETE ON public."StaffRequest" TO ff_owner;
GRANT SELECT ON public."StaffRequest" TO ff_manager;
GRANT INSERT ON public."StaffRequest" TO ff_manager;
GRANT UPDATE ON public."StaffRequest" TO ff_manager;
GRANT DELETE ON public."StaffRequest" TO ff_manager;
GRANT SELECT ON public."StaffRequest" TO ff_custom;
GRANT INSERT ON public."StaffRequest" TO ff_custom;
GRANT UPDATE ON public."StaffRequest" TO ff_custom;
GRANT DELETE ON public."StaffRequest" TO ff_custom;
GRANT SELECT ON public."StaffRequest" TO ff_caretaker;
GRANT INSERT ON public."StaffRequest" TO ff_caretaker;
GRANT UPDATE ON public."StaffRequest" TO ff_caretaker;
GRANT DELETE ON public."StaffRequest" TO ff_caretaker;
GRANT SELECT ON public."StaffRequest" TO ff_kitchen;
GRANT INSERT ON public."StaffRequest" TO ff_kitchen;
GRANT UPDATE ON public."StaffRequest" TO ff_kitchen;
GRANT DELETE ON public."StaffRequest" TO ff_kitchen;
CREATE POLICY staff_read ON public."StaffRequest" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['people.review']::text[]) OR (app.has_perm("organizationId", 'people.self') AND "membershipId" = app.membership_id("organizationId"))));
CREATE POLICY staff_insert ON public."StaffRequest" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.self', 'people.review']::text[]));
CREATE POLICY staff_update ON public."StaffRequest" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.self', 'people.review']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.self', 'people.review']::text[]));
CREATE POLICY staff_delete ON public."StaffRequest" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['people.self', 'people.review']::text[]));

-- ── PayrollPeriod ───────────────────────────────────────────────
ALTER TABLE public."PayrollPeriod" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."PayrollPeriod";
DROP POLICY IF EXISTS guest_read ON public."PayrollPeriod";
DROP POLICY IF EXISTS public_read ON public."PayrollPeriod";
DROP POLICY IF EXISTS member_insert ON public."PayrollPeriod";
DROP POLICY IF EXISTS staff_insert ON public."PayrollPeriod";
DROP POLICY IF EXISTS staff_update ON public."PayrollPeriod";
DROP POLICY IF EXISTS staff_delete ON public."PayrollPeriod";
REVOKE ALL ON public."PayrollPeriod" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."PayrollPeriod" TO ff_owner;
GRANT INSERT ON public."PayrollPeriod" TO ff_owner;
GRANT UPDATE ON public."PayrollPeriod" TO ff_owner;
GRANT DELETE ON public."PayrollPeriod" TO ff_owner;
CREATE POLICY staff_read ON public."PayrollPeriod" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['payroll.read']::text[])));
CREATE POLICY staff_insert ON public."PayrollPeriod" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payroll.manage']::text[]));
CREATE POLICY staff_update ON public."PayrollPeriod" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payroll.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payroll.manage']::text[]));
CREATE POLICY staff_delete ON public."PayrollPeriod" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payroll.manage']::text[]));

-- ── PayrollLine ─────────────────────────────────────────────────
ALTER TABLE public."PayrollLine" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."PayrollLine";
DROP POLICY IF EXISTS guest_read ON public."PayrollLine";
DROP POLICY IF EXISTS public_read ON public."PayrollLine";
DROP POLICY IF EXISTS member_insert ON public."PayrollLine";
DROP POLICY IF EXISTS staff_insert ON public."PayrollLine";
DROP POLICY IF EXISTS staff_update ON public."PayrollLine";
DROP POLICY IF EXISTS staff_delete ON public."PayrollLine";
REVOKE ALL ON public."PayrollLine" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."PayrollLine" TO ff_owner;
GRANT INSERT ON public."PayrollLine" TO ff_owner;
GRANT UPDATE ON public."PayrollLine" TO ff_owner;
GRANT DELETE ON public."PayrollLine" TO ff_owner;
CREATE POLICY staff_read ON public."PayrollLine" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['payroll.read']::text[])));
CREATE POLICY staff_insert ON public."PayrollLine" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payroll.manage']::text[]));
CREATE POLICY staff_update ON public."PayrollLine" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payroll.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payroll.manage']::text[]));
CREATE POLICY staff_delete ON public."PayrollLine" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['payroll.manage']::text[]));

-- ── ReviewInvite ────────────────────────────────────────────────
ALTER TABLE public."ReviewInvite" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ReviewInvite";
DROP POLICY IF EXISTS guest_read ON public."ReviewInvite";
DROP POLICY IF EXISTS public_read ON public."ReviewInvite";
DROP POLICY IF EXISTS member_insert ON public."ReviewInvite";
DROP POLICY IF EXISTS staff_insert ON public."ReviewInvite";
DROP POLICY IF EXISTS staff_update ON public."ReviewInvite";
DROP POLICY IF EXISTS staff_delete ON public."ReviewInvite";
REVOKE ALL ON public."ReviewInvite" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ReviewInvite" TO ff_owner;
GRANT INSERT ON public."ReviewInvite" TO ff_owner;
GRANT UPDATE ON public."ReviewInvite" TO ff_owner;
GRANT DELETE ON public."ReviewInvite" TO ff_owner;
GRANT SELECT ON public."ReviewInvite" TO ff_manager;
GRANT INSERT ON public."ReviewInvite" TO ff_manager;
GRANT UPDATE ON public."ReviewInvite" TO ff_manager;
GRANT DELETE ON public."ReviewInvite" TO ff_manager;
GRANT SELECT ON public."ReviewInvite" TO ff_custom;
GRANT INSERT ON public."ReviewInvite" TO ff_custom;
GRANT UPDATE ON public."ReviewInvite" TO ff_custom;
GRANT DELETE ON public."ReviewInvite" TO ff_custom;
CREATE POLICY staff_read ON public."ReviewInvite" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['review.read']::text[])));
CREATE POLICY staff_insert ON public."ReviewInvite" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage']::text[]));
CREATE POLICY staff_update ON public."ReviewInvite" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage']::text[]));
CREATE POLICY staff_delete ON public."ReviewInvite" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage']::text[]));

-- ── Review ──────────────────────────────────────────────────────
ALTER TABLE public."Review" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."Review";
DROP POLICY IF EXISTS guest_read ON public."Review";
DROP POLICY IF EXISTS public_read ON public."Review";
DROP POLICY IF EXISTS member_insert ON public."Review";
DROP POLICY IF EXISTS staff_insert ON public."Review";
DROP POLICY IF EXISTS staff_update ON public."Review";
DROP POLICY IF EXISTS staff_delete ON public."Review";
REVOKE ALL ON public."Review" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."Review" TO ff_owner;
GRANT INSERT ON public."Review" TO ff_owner;
GRANT UPDATE ON public."Review" TO ff_owner;
GRANT DELETE ON public."Review" TO ff_owner;
GRANT SELECT ON public."Review" TO ff_manager;
GRANT INSERT ON public."Review" TO ff_manager;
GRANT UPDATE ON public."Review" TO ff_manager;
GRANT DELETE ON public."Review" TO ff_manager;
GRANT SELECT ON public."Review" TO ff_custom;
GRANT INSERT ON public."Review" TO ff_custom;
GRANT UPDATE ON public."Review" TO ff_custom;
GRANT DELETE ON public."Review" TO ff_custom;
GRANT SELECT ON public."Review" TO ff_guest;
GRANT SELECT ON public."Review" TO ff_anon;
CREATE POLICY staff_read ON public."Review" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['review.read']::text[])));
CREATE POLICY guest_read ON public."Review" FOR SELECT TO ff_guest
  USING (("publishState" = 'PUBLISHED' OR "bookingId" IN (SELECT app.guest_booking_ids())));
CREATE POLICY public_read ON public."Review" FOR SELECT TO ff_anon, ff_guest
  USING ("publishState" = 'PUBLISHED');
CREATE POLICY staff_insert ON public."Review" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage', 'review.publish']::text[]));
CREATE POLICY staff_update ON public."Review" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage', 'review.publish']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage', 'review.publish']::text[]));
CREATE POLICY staff_delete ON public."Review" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage', 'review.publish']::text[]));

-- ── ReviewNote ──────────────────────────────────────────────────
ALTER TABLE public."ReviewNote" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ReviewNote";
DROP POLICY IF EXISTS guest_read ON public."ReviewNote";
DROP POLICY IF EXISTS public_read ON public."ReviewNote";
DROP POLICY IF EXISTS member_insert ON public."ReviewNote";
DROP POLICY IF EXISTS staff_insert ON public."ReviewNote";
DROP POLICY IF EXISTS staff_update ON public."ReviewNote";
DROP POLICY IF EXISTS staff_delete ON public."ReviewNote";
REVOKE ALL ON public."ReviewNote" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ReviewNote" TO ff_owner;
GRANT INSERT ON public."ReviewNote" TO ff_owner;
GRANT UPDATE ON public."ReviewNote" TO ff_owner;
GRANT DELETE ON public."ReviewNote" TO ff_owner;
GRANT SELECT ON public."ReviewNote" TO ff_manager;
GRANT INSERT ON public."ReviewNote" TO ff_manager;
GRANT UPDATE ON public."ReviewNote" TO ff_manager;
GRANT DELETE ON public."ReviewNote" TO ff_manager;
GRANT SELECT ON public."ReviewNote" TO ff_custom;
GRANT INSERT ON public."ReviewNote" TO ff_custom;
GRANT UPDATE ON public."ReviewNote" TO ff_custom;
GRANT DELETE ON public."ReviewNote" TO ff_custom;
CREATE POLICY staff_read ON public."ReviewNote" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['review.read']::text[])));
CREATE POLICY staff_insert ON public."ReviewNote" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage']::text[]));
CREATE POLICY staff_update ON public."ReviewNote" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage']::text[]));
CREATE POLICY staff_delete ON public."ReviewNote" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage']::text[]));

-- ── ReviewStaff ─────────────────────────────────────────────────
ALTER TABLE public."ReviewStaff" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ReviewStaff";
DROP POLICY IF EXISTS guest_read ON public."ReviewStaff";
DROP POLICY IF EXISTS public_read ON public."ReviewStaff";
DROP POLICY IF EXISTS member_insert ON public."ReviewStaff";
DROP POLICY IF EXISTS staff_insert ON public."ReviewStaff";
DROP POLICY IF EXISTS staff_update ON public."ReviewStaff";
DROP POLICY IF EXISTS staff_delete ON public."ReviewStaff";
REVOKE ALL ON public."ReviewStaff" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ReviewStaff" TO ff_owner;
GRANT INSERT ON public."ReviewStaff" TO ff_owner;
GRANT UPDATE ON public."ReviewStaff" TO ff_owner;
GRANT DELETE ON public."ReviewStaff" TO ff_owner;
GRANT SELECT ON public."ReviewStaff" TO ff_manager;
GRANT INSERT ON public."ReviewStaff" TO ff_manager;
GRANT UPDATE ON public."ReviewStaff" TO ff_manager;
GRANT DELETE ON public."ReviewStaff" TO ff_manager;
GRANT SELECT ON public."ReviewStaff" TO ff_custom;
GRANT INSERT ON public."ReviewStaff" TO ff_custom;
GRANT UPDATE ON public."ReviewStaff" TO ff_custom;
GRANT DELETE ON public."ReviewStaff" TO ff_custom;
CREATE POLICY staff_read ON public."ReviewStaff" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['review.read']::text[])));
CREATE POLICY staff_insert ON public."ReviewStaff" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage']::text[]));
CREATE POLICY staff_update ON public."ReviewStaff" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage']::text[]));
CREATE POLICY staff_delete ON public."ReviewStaff" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['review.manage']::text[]));

-- ── ExportTarget ────────────────────────────────────────────────
ALTER TABLE public."ExportTarget" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ExportTarget";
DROP POLICY IF EXISTS guest_read ON public."ExportTarget";
DROP POLICY IF EXISTS public_read ON public."ExportTarget";
DROP POLICY IF EXISTS member_insert ON public."ExportTarget";
DROP POLICY IF EXISTS staff_insert ON public."ExportTarget";
DROP POLICY IF EXISTS staff_update ON public."ExportTarget";
DROP POLICY IF EXISTS staff_delete ON public."ExportTarget";
REVOKE ALL ON public."ExportTarget" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ExportTarget" TO ff_owner;
GRANT INSERT ON public."ExportTarget" TO ff_owner;
GRANT UPDATE ON public."ExportTarget" TO ff_owner;
GRANT DELETE ON public."ExportTarget" TO ff_owner;
CREATE POLICY staff_read ON public."ExportTarget" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['export.manage']::text[])));
CREATE POLICY staff_insert ON public."ExportTarget" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['export.manage']::text[]));
CREATE POLICY staff_update ON public."ExportTarget" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['export.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['export.manage']::text[]));
CREATE POLICY staff_delete ON public."ExportTarget" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['export.manage']::text[]));

-- ── ExportRun ───────────────────────────────────────────────────
ALTER TABLE public."ExportRun" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ExportRun";
DROP POLICY IF EXISTS guest_read ON public."ExportRun";
DROP POLICY IF EXISTS public_read ON public."ExportRun";
DROP POLICY IF EXISTS member_insert ON public."ExportRun";
DROP POLICY IF EXISTS staff_insert ON public."ExportRun";
DROP POLICY IF EXISTS staff_update ON public."ExportRun";
DROP POLICY IF EXISTS staff_delete ON public."ExportRun";
REVOKE ALL ON public."ExportRun" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ExportRun" TO ff_owner;
GRANT INSERT ON public."ExportRun" TO ff_owner;
GRANT UPDATE ON public."ExportRun" TO ff_owner;
GRANT DELETE ON public."ExportRun" TO ff_owner;
CREATE POLICY staff_read ON public."ExportRun" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['export.manage']::text[])));
CREATE POLICY staff_insert ON public."ExportRun" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['export.manage']::text[]));
CREATE POLICY staff_update ON public."ExportRun" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['export.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['export.manage']::text[]));
CREATE POLICY staff_delete ON public."ExportRun" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['export.manage']::text[]));

-- ── ExportRecord ────────────────────────────────────────────────
ALTER TABLE public."ExportRecord" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ExportRecord";
DROP POLICY IF EXISTS guest_read ON public."ExportRecord";
DROP POLICY IF EXISTS public_read ON public."ExportRecord";
DROP POLICY IF EXISTS member_insert ON public."ExportRecord";
DROP POLICY IF EXISTS staff_insert ON public."ExportRecord";
DROP POLICY IF EXISTS staff_update ON public."ExportRecord";
DROP POLICY IF EXISTS staff_delete ON public."ExportRecord";
REVOKE ALL ON public."ExportRecord" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ExportRecord" TO ff_owner;
GRANT INSERT ON public."ExportRecord" TO ff_owner;
GRANT UPDATE ON public."ExportRecord" TO ff_owner;
GRANT DELETE ON public."ExportRecord" TO ff_owner;
CREATE POLICY staff_read ON public."ExportRecord" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['export.manage']::text[])));
CREATE POLICY staff_insert ON public."ExportRecord" FOR INSERT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['export.manage']::text[]));
CREATE POLICY staff_update ON public."ExportRecord" FOR UPDATE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['export.manage']::text[]))
  WITH CHECK (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['export.manage']::text[]));
CREATE POLICY staff_delete ON public."ExportRecord" FOR DELETE TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND app.has_any_perm("organizationId", ARRAY['export.manage']::text[]));

-- ── SiteVisit ───────────────────────────────────────────────────
ALTER TABLE public."SiteVisit" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."SiteVisit";
DROP POLICY IF EXISTS guest_read ON public."SiteVisit";
DROP POLICY IF EXISTS public_read ON public."SiteVisit";
DROP POLICY IF EXISTS member_insert ON public."SiteVisit";
DROP POLICY IF EXISTS staff_insert ON public."SiteVisit";
DROP POLICY IF EXISTS staff_update ON public."SiteVisit";
DROP POLICY IF EXISTS staff_delete ON public."SiteVisit";
REVOKE ALL ON public."SiteVisit" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."SiteVisit" TO ff_owner;
GRANT SELECT ON public."SiteVisit" TO ff_manager;
GRANT SELECT ON public."SiteVisit" TO ff_custom;
CREATE POLICY staff_read ON public."SiteVisit" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read', 'crm.read']::text[])));

-- ── ReportDispatch ──────────────────────────────────────────────
ALTER TABLE public."ReportDispatch" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."ReportDispatch";
DROP POLICY IF EXISTS guest_read ON public."ReportDispatch";
DROP POLICY IF EXISTS public_read ON public."ReportDispatch";
DROP POLICY IF EXISTS member_insert ON public."ReportDispatch";
DROP POLICY IF EXISTS staff_insert ON public."ReportDispatch";
DROP POLICY IF EXISTS staff_update ON public."ReportDispatch";
DROP POLICY IF EXISTS staff_delete ON public."ReportDispatch";
REVOKE ALL ON public."ReportDispatch" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
GRANT SELECT ON public."ReportDispatch" TO ff_owner;
CREATE POLICY staff_read ON public."ReportDispatch" AS PERMISSIVE FOR SELECT TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen
  USING (app.can_access_property("organizationId", "propertyId") AND (app.has_any_perm("organizationId", ARRAY['books.read']::text[])));

-- ── RateLimitBucket ─────────────────────────────────────────────
ALTER TABLE public."RateLimitBucket" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_read ON public."RateLimitBucket";
DROP POLICY IF EXISTS guest_read ON public."RateLimitBucket";
DROP POLICY IF EXISTS public_read ON public."RateLimitBucket";
DROP POLICY IF EXISTS member_insert ON public."RateLimitBucket";
DROP POLICY IF EXISTS staff_insert ON public."RateLimitBucket";
DROP POLICY IF EXISTS staff_update ON public."RateLimitBucket";
DROP POLICY IF EXISTS staff_delete ON public."RateLimitBucket";
REVOKE ALL ON public."RateLimitBucket" FROM PUBLIC, ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
-- system table: no app role has any access
