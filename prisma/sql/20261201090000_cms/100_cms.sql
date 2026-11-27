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
