-- Integrity rules Prisma can't express. PLAN.md §2.3.

-- ── Inventory: the double-booking guard ───────────────────────────────
ALTER TABLE "ResourceClaim"
  ADD CONSTRAINT rc_times  CHECK ("endAt" > "startAt" AND "blockedUntil" >= "endAt"),
  ADD CONSTRAINT rc_hold   CHECK ("holdExpiresAt" IS NULL OR "active"),
  ADD CONSTRAINT rc_source CHECK (
        ("kind" IN ('BOOKING','CHECKOUT_HOLD','MANUAL_HOLD') AND "bookingProductId" IS NOT NULL
             AND "blockId" IS NULL AND "channelReservationId" IS NULL)
     OR ("kind" IN ('OWNER_BLOCK','MAINTENANCE') AND "blockId" IS NOT NULL
             AND "bookingProductId" IS NULL AND "channelReservationId" IS NULL)
     OR ("kind" = 'CHANNEL' AND "channelReservationId" IS NOT NULL AND "blockId" IS NULL));

-- No two ACTIVE claims on one unit may overlap. blockedUntil = endAt + turnover buffer.
ALTER TABLE "ResourceClaim"
  ADD CONSTRAINT rc_no_overlap EXCLUDE USING gist (
        "organizationId" WITH =,
        "unitId"         WITH =,
        tstzrange("startAt", "blockedUntil", '[)') WITH &&
  ) WHERE ("active");

CREATE OR REPLACE FUNCTION app.fn_claim_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE max_hours int; buffer_min int;
BEGIN
  SELECT "manualHoldMaxHours", "turnoverBufferMinutes" INTO max_hours, buffer_min
    FROM "Property" WHERE "id" = NEW."propertyId";
  IF NEW."blockedUntil" < NEW."endAt" + make_interval(mins => buffer_min) THEN
    RAISE EXCEPTION 'claim buffer shorter than property turnover buffer (% min)', buffer_min
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."kind" = 'MANUAL_HOLD' AND NEW."active" THEN
    IF NEW."holdExpiresAt" IS NULL OR NEW."holdExpiresAt" > now() + make_interval(hours => max_hours) THEN
      RAISE EXCEPTION 'manual hold must expire within % hours', max_hours USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rc_rules BEFORE INSERT OR UPDATE ON "ResourceClaim"
  FOR EACH ROW EXECUTE FUNCTION app.fn_claim_rules();

ALTER TABLE "InventoryBlock" ADD CONSTRAINT blk_times CHECK ("endAt" > "startAt");

-- ── Bookings ──────────────────────────────────────────────────────────
ALTER TABLE "Booking"
  ADD CONSTRAINT bk_times CHECK ("endAt" > "startAt" AND "checkOutDate" >= "checkInDate"),
  ADD CONSTRAINT bk_pax   CHECK ("adults" >= 1),
  ADD CONSTRAINT bk_hold  CHECK ("status" NOT IN ('AWAITING_PAYMENT','HELD') OR "holdExpiresAt" IS NOT NULL);

-- App roles create bookings only as holds; history imports run as the system role.
CREATE OR REPLACE FUNCTION app.fn_booking_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user LIKE 'ff\_%' AND NEW."status" NOT IN ('AWAITING_PAYMENT','HELD') THEN
    RAISE EXCEPTION 'bookings start as AWAITING_PAYMENT or HELD (got %)', NEW."status"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bk_insert_guard BEFORE INSERT ON "Booking"
  FOR EACH ROW EXECUTE FUNCTION app.fn_booking_insert_guard();

-- Allowed transitions (PLAN.md §3).
CREATE OR REPLACE FUNCTION app.fn_booking_transition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ok boolean;
BEGIN
  IF NEW."status" = OLD."status" THEN RETURN NEW; END IF;
  ok := (OLD."status", NEW."status") IN (
    ('AWAITING_PAYMENT','CONFIRMED'), ('AWAITING_PAYMENT','HOLD_EXPIRED'), ('AWAITING_PAYMENT','CANCELLED'), ('AWAITING_PAYMENT','PAYMENT_CONFLICT'),
    ('HELD','CONFIRMED'), ('HELD','HOLD_EXPIRED'), ('HELD','CANCELLED'), ('HELD','PAYMENT_CONFLICT'),
    ('HOLD_EXPIRED','CONFIRMED'), ('HOLD_EXPIRED','PAYMENT_CONFLICT'),
    ('PAYMENT_CONFLICT','CONFIRMED'), ('PAYMENT_CONFLICT','CANCELLED'),
    ('CONFIRMED','PRE_ARRIVAL'), ('CONFIRMED','CHECKED_IN'), ('CONFIRMED','CANCELLED'), ('CONFIRMED','NO_SHOW'),
    ('PRE_ARRIVAL','CHECKED_IN'), ('PRE_ARRIVAL','CANCELLED'), ('PRE_ARRIVAL','NO_SHOW'),
    ('CHECKED_IN','CHECKED_OUT'), ('CHECKED_IN','PRE_ARRIVAL'),
    ('CHECKED_OUT','CLOSED'), ('CHECKED_OUT','CHECKED_IN'),
    ('NO_SHOW','CLOSED'), ('CANCELLED','CLOSED')
  );
  IF NOT ok THEN
    RAISE EXCEPTION 'booking transition % -> % is not allowed', OLD."status", NEW."status"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bk_transition BEFORE UPDATE OF "status" ON "Booking"
  FOR EACH ROW EXECUTE FUNCTION app.fn_booking_transition();

-- Confirmation gate (B-S04): CONFIRMED only when verified receipts cover the STAY folio.
CREATE OR REPLACE FUNCTION app.fn_booking_fully_paid() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE due bigint; paid bigint;
BEGIN
  SELECT coalesce(sum(fl."amountPaise" + fl."taxPaise"), 0) INTO due
    FROM "Folio" f JOIN "FolioLine" fl ON fl."folioId" = f."id" AND fl."voidedAt" IS NULL
   WHERE f."bookingId" = NEW."id" AND f."kind" = 'STAY';
  SELECT coalesce(sum(ra."amountPaise"), 0) INTO paid
    FROM "ReceiptAllocation" ra JOIN "Receipt" r ON r."id" = ra."receiptId" AND r."status" = 'VERIFIED'
   WHERE ra."bookingId" = NEW."id";
  IF due = 0 OR paid < due THEN
    RAISE EXCEPTION 'booking % cannot be confirmed: verified % of % paise', NEW."code", paid, due
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bk_confirm_gate BEFORE UPDATE OF "status" ON "Booking"
  FOR EACH ROW WHEN (NEW."status" = 'CONFIRMED' AND OLD."status" IS DISTINCT FROM 'CONFIRMED')
  EXECUTE FUNCTION app.fn_booking_fully_paid();

CREATE UNIQUE INDEX bguest_one_primary ON "BookingGuest" ("bookingId") WHERE "isPrimary";
CREATE UNIQUE INDEX policy_one_approved ON "Policy" ("propertyId", "kind")
  WHERE "status" = 'APPROVED' AND "effectiveTo" IS NULL;
-- staff/vendor meal rows have bookingId NULL: make NULLs collide
DROP INDEX IF EXISTS "MealService_propertyId_date_mealType_population_bookingId_key";
CREATE UNIQUE INDEX "MealService_propertyId_date_mealType_population_bookingId_key"
  ON "MealService" ("propertyId", "date", "mealType", "population", "bookingId") NULLS NOT DISTINCT;

-- ── Money ─────────────────────────────────────────────────────────────
ALTER TABLE "JournalLine" ADD CONSTRAINT jl_one_side CHECK (
  ("debitPaise" > 0 AND "creditPaise" = 0) OR ("creditPaise" > 0 AND "debitPaise" = 0));

CREATE OR REPLACE FUNCTION app.fn_entry_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d bigint; c bigint; n int; bad int;
BEGIN
  SELECT coalesce(sum("debitPaise"),0), coalesce(sum("creditPaise"),0), count(*)
    INTO d, c, n FROM "JournalLine" WHERE "journalEntryId" = NEW."journalEntryId";
  IF d <> c OR n < 2 THEN
    RAISE EXCEPTION 'journal entry % unbalanced: debit % credit % lines %', NEW."journalEntryId", d, c, n
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT count(*) INTO bad FROM "JournalLine" jl
    JOIN "JournalEntry" je ON je."id" = jl."journalEntryId"
    JOIN "LedgerAccount" la ON la."id" = jl."accountId"
   WHERE jl."journalEntryId" = NEW."journalEntryId" AND la."legalEntityId" <> je."legalEntityId";
  IF bad > 0 THEN
    RAISE EXCEPTION 'journal entry % mixes legal entities', NEW."journalEntryId" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER je_balanced AFTER INSERT ON "JournalLine"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.fn_entry_balanced();

CREATE OR REPLACE FUNCTION app.fn_forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; post a reversal instead', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER je_immutable BEFORE UPDATE OR DELETE ON "JournalEntry" FOR EACH ROW EXECUTE FUNCTION app.fn_forbid_change();
CREATE TRIGGER jl_immutable BEFORE UPDATE OR DELETE ON "JournalLine"  FOR EACH ROW EXECUTE FUNCTION app.fn_forbid_change();
CREATE TRIGGER sm_immutable BEFORE UPDATE OR DELETE ON "StockMovement" FOR EACH ROW EXECUTE FUNCTION app.fn_forbid_change();
CREATE TRIGGER al_immutable BEFORE UPDATE OR DELETE ON "AuditLog"     FOR EACH ROW EXECUTE FUNCTION app.fn_forbid_change();

CREATE OR REPLACE FUNCTION app.fn_period_open() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "FiscalPeriod" fp
              WHERE fp."legalEntityId" = NEW."legalEntityId"
                AND fp."month" = to_char(NEW."effectiveDate", 'YYYY-MM')
                AND fp."status" = 'LOCKED') THEN
    RAISE EXCEPTION 'period % is locked for this legal entity', to_char(NEW."effectiveDate", 'YYYY-MM')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER je_period_open BEFORE INSERT ON "JournalEntry" FOR EACH ROW EXECUTE FUNCTION app.fn_period_open();

CREATE OR REPLACE FUNCTION app.fn_folio_void_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'folio lines are never deleted; void them' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['voidedAt','voidReason','approvedByMembershipId','updatedAt'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['voidedAt','voidReason','approvedByMembershipId','updatedAt']) THEN
    RAISE EXCEPTION 'folio lines can only be voided; add a replacement line' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fl_void_only BEFORE UPDATE OR DELETE ON "FolioLine" FOR EACH ROW EXECUTE FUNCTION app.fn_folio_void_only();

ALTER TABLE "Receipt"      ADD CONSTRAINT rcpt_amount CHECK ("amountPaise" > 0);
ALTER TABLE "Receipt"      ADD CONSTRAINT rcpt_verifier CHECK ("verifiedByMembershipId" IS NULL
                                 OR "enteredByMembershipId" IS NULL
                                 OR "verifiedByMembershipId" <> "enteredByMembershipId");
ALTER TABLE "Refund"       ADD CONSTRAINT rf_amount   CHECK ("amountPaise" > 0);
ALTER TABLE "Expense"      ADD CONSTRAINT ex_total    CHECK ("totalPaise" = "amountPaise" + "taxPaise");
ALTER TABLE "CashHandover" ADD CONSTRAINT ch_variance CHECK ("variancePaise" = "countedPaise" - "expectedPaise"),
                           ADD CONSTRAINT ch_accounts CHECK ("fromAccountId" <> "toAccountId");
ALTER TABLE "Transfer"     ADD CONSTRAINT tr_accounts CHECK ("fromAccountId" <> "toAccountId" AND "amountPaise" > 0);
ALTER TABLE "Coupon"       ADD CONSTRAINT cp_uses     CHECK ("maxUses" IS NULL OR "usesCount" <= "maxUses");
ALTER TABLE "Review"       ADD CONSTRAINT rv_rating   CHECK ("rating" BETWEEN 1 AND 5);
-- F5: published only if >= 4 stars, admin-approved and consented
ALTER TABLE "Review"       ADD CONSTRAINT rv_publish  CHECK ("publishState" <> 'PUBLISHED'
                                 OR ("rating" >= 4 AND "approvedByMembershipId" IS NOT NULL AND "publicationConsent"));

-- ── Search ────────────────────────────────────────────────────────────
CREATE INDEX contact_name_trgm  ON "Contact" USING gin (("firstName" || ' ' || coalesce("lastName", '')) gin_trgm_ops);
CREATE INDEX contact_phone_trgm ON "Contact" USING gin ("phoneE164" gin_trgm_ops);
