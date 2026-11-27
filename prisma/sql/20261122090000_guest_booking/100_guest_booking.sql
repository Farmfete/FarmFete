-- ── Guest booking flow & payments (ADR-0005) ──────────────────────────

-- Confirmation gate, revised: a booking confirms once verified payments reach the amount
-- it must pay up front. `requiredUpfrontPaise` is set at checkout from the property's advance
-- percentage when the guest chooses to pay an advance; NULL keeps the original rule (the
-- whole STAY folio), which is what staff-made bookings still use.
CREATE OR REPLACE FUNCTION app.fn_booking_fully_paid() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE due bigint; paid bigint; required bigint;
BEGIN
  SELECT coalesce(sum(fl."amountPaise" + fl."taxPaise"), 0) INTO due
    FROM "Folio" f JOIN "FolioLine" fl ON fl."folioId" = f."id" AND fl."voidedAt" IS NULL
   WHERE f."bookingId" = NEW."id" AND f."kind" = 'STAY';
  SELECT coalesce(sum(ra."amountPaise"), 0) INTO paid
    FROM "ReceiptAllocation" ra JOIN "Receipt" r ON r."id" = ra."receiptId" AND r."status" = 'VERIFIED'
   WHERE ra."bookingId" = NEW."id";
  required := least(coalesce(NEW."requiredUpfrontPaise", due), due);
  IF due = 0 OR paid < required THEN
    RAISE EXCEPTION 'booking % cannot be confirmed: verified % of % paise required', NEW."code", paid, required
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

ALTER TABLE "Booking" ADD CONSTRAINT bk_upfront_nonneg CHECK ("requiredUpfrontPaise" IS NULL OR "requiredUpfrontPaise" >= 0);
ALTER TABLE "Booking" ADD CONSTRAINT bk_plan_upfront
  CHECK ("paymentPlan" = 'FULL' OR "requiredUpfrontPaise" IS NOT NULL);

ALTER TABLE "Property" ADD CONSTRAINT prop_advance_bp CHECK ("advancePercentBp" BETWEEN 0 AND 10000);
ALTER TABLE "Property" ADD CONSTRAINT prop_balance_days CHECK ("balanceLinkDaysBefore" BETWEEN 0 AND 60 AND "preArrivalOpensDays" BETWEEN 0 AND 60);

-- One open change request per booking: the manager decides one thing at a time.
CREATE UNIQUE INDEX bcr_one_pending ON "BookingChangeRequest" ("bookingId") WHERE "status" = 'PENDING';

-- A gateway intent's money is never counted twice: one receipt per provider payment.
CREATE UNIQUE INDEX pi_provider_payment ON "PaymentIntent" ("providerAccountId", "providerPaymentId")
  WHERE "providerPaymentId" IS NOT NULL;

ALTER TABLE "PaymentIntent" ADD CONSTRAINT pi_amount_positive CHECK ("amountPaise" > 0);
