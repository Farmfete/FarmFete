-- Units & availability (PLAN.md §2.4, ADR 0002).

-- ── Claim source check now references bookingUnitId ───────────────────
ALTER TABLE "ResourceClaim" DROP CONSTRAINT IF EXISTS rc_source;
ALTER TABLE "ResourceClaim" ADD CONSTRAINT rc_source CHECK (
      ("kind" IN ('BOOKING','CHECKOUT_HOLD','MANUAL_HOLD') AND "bookingUnitId" IS NOT NULL
           AND "blockId" IS NULL AND "channelReservationId" IS NULL)
   OR ("kind" IN ('OWNER_BLOCK','MAINTENANCE') AND "blockId" IS NOT NULL
           AND "bookingUnitId" IS NULL AND "channelReservationId" IS NULL)
   OR ("kind" = 'CHANNEL' AND "channelReservationId" IS NOT NULL AND "blockId" IS NULL));

-- ── Claims land on LEAF units only ────────────────────────────────────
-- A whole-property booking is stored as one claim per child unit, so the exclusion
-- constraint (per unit) is what makes "whole blocks children and vice versa" impossible
-- to violate. A claim on a parent row would bypass that, so it is refused.
CREATE OR REPLACE FUNCTION app.fn_claim_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE max_hours int; buffer_min int;
BEGIN
  IF EXISTS (SELECT 1 FROM "Unit" c WHERE c."parentUnitId" = NEW."unitId") THEN
    RAISE EXCEPTION 'claims must target leaf units; % has child units', NEW."unitId"
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT "manualHoldMaxHours", "turnoverBufferMinutes" INTO max_hours, buffer_min
    FROM "Property" WHERE "id" = NEW."propertyId";
  -- Turnover buffer applies to stays (bookings, holds, channel reservations), not to blocks.
  IF NEW."kind" IN ('BOOKING','CHECKOUT_HOLD','MANUAL_HOLD','CHANNEL')
     AND NEW."blockedUntil" < NEW."endAt" + make_interval(mins => buffer_min) THEN
    RAISE EXCEPTION 'claim buffer shorter than property turnover buffer (% min)', buffer_min
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."kind" = 'MANUAL_HOLD' AND NEW."active" THEN
    -- clock_timestamp(), not now(): now() is the transaction start, a moment before the app
    -- computed the expiry. Two minutes of grace covers app/DB clock skew.
    IF NEW."holdExpiresAt" IS NULL
       OR NEW."holdExpiresAt" > clock_timestamp() + make_interval(hours => max_hours, mins => 2) THEN
      RAISE EXCEPTION 'manual hold must expire within % hours', max_hours USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW."kind" = 'CHECKOUT_HOLD' AND NEW."active" AND NEW."holdExpiresAt" IS NULL THEN
    RAISE EXCEPTION 'checkout hold needs an expiry' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- ── Unit tree: one level, WHOLE_PROPERTY parents only ─────────────────
CREATE OR REPLACE FUNCTION app.fn_unit_tree() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_kind text;
BEGIN
  IF NEW."parentUnitId" IS NOT NULL THEN
    IF NEW."parentUnitId" = NEW."id" THEN
      RAISE EXCEPTION 'a unit cannot be its own parent' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."kind" = 'WHOLE_PROPERTY' THEN
      RAISE EXCEPTION 'a whole-property unit cannot have a parent' USING ERRCODE = 'check_violation';
    END IF;
    SELECT "kind"::text INTO parent_kind FROM "Unit" WHERE "id" = NEW."parentUnitId";
    IF parent_kind IS DISTINCT FROM 'WHOLE_PROPERTY' THEN
      RAISE EXCEPTION 'only a whole-property unit can contain other units' USING ERRCODE = 'check_violation';
    END IF;
    -- a unit that already holds its own claims can't become a parent
    IF EXISTS (SELECT 1 FROM "ResourceClaim" r WHERE r."unitId" = NEW."parentUnitId" AND r."active") THEN
      RAISE EXCEPTION 'the whole-property unit already has its own bookings; release them before adding child units'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD."kind" = 'WHOLE_PROPERTY' AND NEW."kind" <> 'WHOLE_PROPERTY'
     AND EXISTS (SELECT 1 FROM "Unit" c WHERE c."parentUnitId" = NEW."id") THEN
    RAISE EXCEPTION 'move its child units out before changing a whole-property unit''s type'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS unit_tree ON "Unit";
CREATE TRIGGER unit_tree BEFORE INSERT OR UPDATE OF "parentUnitId", "kind" ON "Unit"
  FOR EACH ROW EXECUTE FUNCTION app.fn_unit_tree();

ALTER TABLE "Unit"
  ADD CONSTRAINT unit_capacity CHECK ("maxOccupancy" >= 1 AND "baseOccupancy" >= 1 AND "baseOccupancy" <= "maxOccupancy"
                                      AND "bedrooms" >= 0 AND "bedCount" >= 0);
ALTER TABLE "AddOn" ADD CONSTRAINT addon_price CHECK ("pricePaise" >= 0);

-- ── Leaf units of any unit (itself if it has no children) ─────────────
CREATE OR REPLACE FUNCTION app.leaf_units(unit uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c."id" FROM "Unit" c WHERE c."parentUnitId" = unit
  UNION ALL
  SELECT unit WHERE NOT EXISTS (SELECT 1 FROM "Unit" c WHERE c."parentUnitId" = unit)
$$;
REVOKE ALL ON FUNCTION app.leaf_units(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.leaf_units(uuid) TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen;

-- Unit structure (name, kind, capacity, tree, flags) is owner-only. Other app roles that can
-- write units (inventory.manage) may change housekeeping readiness and nothing else.
CREATE OR REPLACE FUNCTION app.fn_unit_owner_fields() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF current_user NOT LIKE 'ff\_%' OR current_user = 'ff_owner' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'only the owner can add or remove units' USING ERRCODE = '42501';
  END IF;
  IF (to_jsonb(NEW) - 'readiness' - 'updatedAt') IS DISTINCT FROM (to_jsonb(OLD) - 'readiness' - 'updatedAt') THEN
    RAISE EXCEPTION 'only the owner can change unit details' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS unit_owner_fields ON "Unit";
CREATE TRIGGER unit_owner_fields BEFORE INSERT OR UPDATE OR DELETE ON "Unit"
  FOR EACH ROW EXECUTE FUNCTION app.fn_unit_owner_fields();
