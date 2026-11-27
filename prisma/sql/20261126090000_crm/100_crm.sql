-- CRM: a lost query always says why (NOT VALID: older imported rows are left as they were).
ALTER TABLE "Enquiry" ADD CONSTRAINT enq_lost_reason CHECK ("status" <> 'LOST' OR length(btrim(coalesce("lostReason", ''))) >= 3) NOT VALID;

-- Repeat-guest discount tiers: 5% from the 2nd stay, 10% from the 4th.
-- Existing "repeat guest" rules become the 2nd-stay tier; a 4th-stay tier is added beside each,
-- with the same on/off state (the Owner switches them in Pricing → Rules).
UPDATE "PricingRule" SET "minStays" = 2 WHERE "kind" = 'REPEAT_GUEST' AND "minStays" IS NULL;
INSERT INTO "PricingRule" ("id", "organizationId", "propertyId", "kind", "name", "adjustBp", "minAllowedBp", "maxAllowedBp", "minStays", "channel", "isActive", "createdAt", "updatedAt")
SELECT gen_random_uuid(), r."organizationId", r."propertyId", 'REPEAT_GUEST', 'Welcome back (4th stay)', -1000, r."minAllowedBp", r."maxAllowedBp", 4, r."channel", r."isActive", now(), now()
FROM "PricingRule" r
WHERE r."kind" = 'REPEAT_GUEST' AND r."minStays" = 2
  AND NOT EXISTS (SELECT 1 FROM "PricingRule" x WHERE x."propertyId" = r."propertyId" AND x."kind" = 'REPEAT_GUEST' AND x."minStays" = 4);
