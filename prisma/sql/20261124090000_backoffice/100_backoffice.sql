-- ── Bookings back-office (ADR-0007) ───────────────────────────────────

-- Confirmation gate, revised again: only money paid towards the STAY folio counts. A
-- security deposit (a receipt with no folio, held as a liability) never confirms a booking.
CREATE OR REPLACE FUNCTION app.fn_booking_fully_paid() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE due bigint; paid bigint; required bigint;
BEGIN
  SELECT coalesce(sum(fl."amountPaise" + fl."taxPaise"), 0) INTO due
    FROM "Folio" f JOIN "FolioLine" fl ON fl."folioId" = f."id" AND fl."voidedAt" IS NULL
   WHERE f."bookingId" = NEW."id" AND f."kind" = 'STAY';
  SELECT coalesce(sum(ra."amountPaise"), 0) INTO paid
    FROM "ReceiptAllocation" ra
    JOIN "Receipt" r ON r."id" = ra."receiptId" AND r."status" = 'VERIFIED'
    JOIN "Folio" f ON f."id" = ra."folioId" AND f."kind" = 'STAY'
   WHERE ra."bookingId" = NEW."id";
  required := least(coalesce(NEW."requiredUpfrontPaise", due), due);
  IF due = 0 OR paid < required THEN
    RAISE EXCEPTION 'booking % cannot be confirmed: verified % of % paise required', NEW."code", paid, required
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

ALTER TABLE "Booking" ADD CONSTRAINT bk_deposit_nonneg CHECK ("securityDepositPaise" >= 0);

-- A deposit receipt is held whole (no folio); applying part of it to damages adds an
-- allocation to the EXTRAS folio. Stay/extras receipts always name their folio.
CREATE OR REPLACE FUNCTION app.fn_allocation_folio() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE purpose text; fkind text;
BEGIN
  SELECT r."purpose"::text INTO purpose FROM "Receipt" r WHERE r."id" = NEW."receiptId";
  IF NEW."folioId" IS NOT NULL THEN
    SELECT f."kind"::text INTO fkind FROM "Folio" f WHERE f."id" = NEW."folioId";
  END IF;
  IF purpose = 'SECURITY_DEPOSIT' AND fkind IS NOT NULL AND fkind <> 'EXTRAS' THEN
    RAISE EXCEPTION 'a security deposit can only be applied to extras (damages, extra charges)' USING ERRCODE = 'check_violation';
  END IF;
  IF purpose IN ('STAY', 'EXTRAS') AND NEW."folioId" IS NULL THEN
    RAISE EXCEPTION '% receipts must be allocated to a folio', purpose USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ra_folio_rules ON "ReceiptAllocation";
CREATE TRIGGER ra_folio_rules BEFORE INSERT OR UPDATE ON "ReceiptAllocation" FOR EACH ROW EXECUTE FUNCTION app.fn_allocation_folio();

-- Security deposits are a liability (2030). Add the account to every legal entity that lacks one.
INSERT INTO "LedgerAccount" ("id", "organizationId", "legalEntityId", "code", "name", "type", "subtype", "isSystem", "createdAt", "updatedAt")
SELECT gen_random_uuid(), le."organizationId", le."id", '2030', 'Security Deposits Held', 'LIABILITY', 'SECURITY_DEPOSIT', true, now(), now()
  FROM "LegalEntity" le
 WHERE NOT EXISTS (SELECT 1 FROM "LedgerAccount" a WHERE a."legalEntityId" = le."id" AND a."subtype" = 'SECURITY_DEPOSIT')
   AND NOT EXISTS (SELECT 1 FROM "LedgerAccount" a WHERE a."legalEntityId" = le."id" AND a."code" = '2030');
