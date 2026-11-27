-- ── data rules the app also checks (the database is the last line) ─────────────────────

ALTER TABLE "StayRule" ALTER COLUMN "weekdays" SET DEFAULT '{}';
ALTER TABLE "Coupon" ALTER COLUMN "channels" SET DEFAULT '{}';

ALTER TABLE "UnitRate"
  ADD CONSTRAINT unit_rate_amounts CHECK (
    "basePaise" > 0 AND "extraAdultPaise" >= 0 AND "extraChildPaise" >= 0 AND "petPaise" >= 0
    AND coalesce("friPaise", 1) > 0 AND coalesce("satPaise", 1) > 0 AND coalesce("sunPaise", 1) > 0
    AND coalesce("floorPaise", 0) >= 0
    AND ("floorPaise" IS NULL OR "ceilingPaise" IS NULL OR "floorPaise" <= "ceilingPaise")
  );

-- Manual overrides always carry a reason.
ALTER TABLE "RateOverride"
  ADD CONSTRAINT rate_override_reason CHECK (length(btrim("reason")) >= 3),
  ADD CONSTRAINT rate_override_amount CHECK ("ratePaise" > 0);

ALTER TABLE "StayRule"
  ADD CONSTRAINT stay_rule_reason CHECK (length(btrim("reason")) >= 3),
  ADD CONSTRAINT stay_rule_dates CHECK ("startDate" IS NULL OR "endDate" IS NULL OR "endDate" > "startDate"),
  ADD CONSTRAINT stay_rule_effect CHECK ("minNights" >= 2 OR "closedToArrival" OR "closedToDeparture"),
  ADD CONSTRAINT stay_rule_weekdays CHECK ("weekdays" <@ ARRAY[0,1,2,3,4,5,6]);

ALTER TABLE "Season"
  ADD CONSTRAINT season_dates CHECK ("endDate" > "startDate"),
  ADD CONSTRAINT season_fixed_positive CHECK ("adjustType" <> 'FIXED' OR "adjustValue" > 0),
  ADD CONSTRAINT season_percent_range CHECK ("adjustType" <> 'PERCENT' OR "adjustValue" BETWEEN -9000 AND 30000),
  ADD CONSTRAINT season_min_nights CHECK ("minNights" IS NULL OR "minNights" BETWEEN 1 AND 30);

ALTER TABLE "PricingRule"
  ADD CONSTRAINT pricing_rule_guardrail CHECK ("adjustBp" BETWEEN "minAllowedBp" AND "maxAllowedBp"),
  ADD CONSTRAINT pricing_rule_params CHECK (
    ("kind" <> 'OCCUPANCY' OR "thresholdBp" BETWEEN 1 AND 10000)
    AND ("kind" NOT IN ('LAST_MINUTE', 'EARLY_BIRD') OR "days" >= 0)
    AND ("kind" <> 'LENGTH_OF_STAY' OR "minNights" >= 2)
  );

ALTER TABLE "Coupon"
  ADD CONSTRAINT coupon_value CHECK (("type" = 'PERCENT' AND "value" BETWEEN 1 AND 10000) OR ("type" = 'FLAT' AND "value" > 0)),
  ADD CONSTRAINT coupon_uses CHECK ("maxUses" IS NULL OR "maxUses" >= 1);

ALTER TABLE "Property"
  ADD CONSTRAINT property_manager_discount_cap CHECK ("managerDiscountCapBp" BETWEEN 0 AND 10000);

-- ── accepted quotes are frozen ─────────────────────────────────────────────────────────
-- A hold or booking keeps the quote it was sold at. Rule edits never reach it, and nobody
-- (app role or not) can rewrite an accepted quote's prices or lines afterwards.

CREATE OR REPLACE FUNCTION app.fn_quote_frozen() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'ACCEPTED' AND (
       NEW."subtotalPaise" IS DISTINCT FROM OLD."subtotalPaise"
    OR NEW."discountPaise" IS DISTINCT FROM OLD."discountPaise"
    OR NEW."taxPaise"      IS DISTINCT FROM OLD."taxPaise"
    OR NEW."totalPaise"    IS DISTINCT FROM OLD."totalPaise"
    OR NEW."inputs"        IS DISTINCT FROM OLD."inputs"
    OR NEW."ruleVersion"   IS DISTINCT FROM OLD."ruleVersion"
    OR NEW."channel"       IS DISTINCT FROM OLD."channel"
    OR NEW."status" NOT IN ('ACCEPTED', 'SUPERSEDED')
  ) THEN
    RAISE EXCEPTION 'quote % is accepted; its price is frozen (issue a new version instead)', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS quote_frozen ON "Quote";
CREATE TRIGGER quote_frozen BEFORE UPDATE ON "Quote" FOR EACH ROW EXECUTE FUNCTION app.fn_quote_frozen();

-- Lines are written while the quote is a DRAFT; accepting it freezes them for good.
CREATE OR REPLACE FUNCTION app.fn_quote_line_frozen() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Quote" WHERE "id" = COALESCE(NEW."quoteId", OLD."quoteId") AND "status" = 'ACCEPTED') THEN
    RAISE EXCEPTION 'quote % is accepted; its lines are frozen', COALESCE(NEW."quoteId", OLD."quoteId")
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
DROP TRIGGER IF EXISTS quote_line_frozen ON "QuoteLine";
CREATE TRIGGER quote_line_frozen BEFORE INSERT OR UPDATE OR DELETE ON "QuoteLine"
  FOR EACH ROW EXECUTE FUNCTION app.fn_quote_line_frozen();
