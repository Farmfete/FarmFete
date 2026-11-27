-- Accounts: the existing chart takes its keys (the rest of the chart is created on first use
-- by ensureChart, because a new enum value can't be used in the migration that adds it).
UPDATE "LedgerAccount" la SET "code" = '6035', "name" = 'Diesel / generator'
 WHERE la."code" = '5050' AND la."subtype" = 'OPERATING_EXPENSE'
   AND NOT EXISTS (SELECT 1 FROM "LedgerAccount" x WHERE x."legalEntityId" = la."legalEntityId" AND x."code" = '6035');

UPDATE "LedgerAccount" SET "subtype" = 'OUTPUT_TAX', "name" = 'GST payable' WHERE "code" = '2015' AND "subtype" = 'TAX_SUSPENSE';

UPDATE "LedgerAccount" la SET "systemKey" = k.key
  FROM (VALUES
    ('1010', 'cash_owner'), ('1011', 'cash_property'), ('1020', 'bank_hdfc'), ('1021', 'bank_sbi'), ('1030', 'razorpay'), ('1040', 'ota_receivable'),
    ('2015', 'gst_payable'), ('2030', 'deposits'), ('2040', 'staff_payable'),
    ('4010', 'rev_stay'), ('4030', 'rev_fnb'), ('4040', 'rev_addon'), ('4050', 'rev_cancellation'),
    ('5010', 'fnb_purchases'), ('6035', 'diesel'), ('6040', 'repairs')
  ) AS k(code, key)
 WHERE la."code" = k.code AND la."systemKey" IS NULL;

-- Old seed names, brought to the chart's names (accounts the Owner renamed keep their names).
UPDATE "LedgerAccount" SET "name" = 'Cash with owner' WHERE "systemKey" = 'cash_owner' AND "name" = 'Cash — Admin';
UPDATE "LedgerAccount" SET "name" = 'Razorpay settlement' WHERE "systemKey" = 'razorpay' AND "name" = 'Gateway Clearing';
UPDATE "LedgerAccount" SET "name" = 'Room / stay revenue' WHERE "systemKey" = 'rev_stay' AND "name" = 'Accommodation Receipts';
UPDATE "LedgerAccount" SET "name" = 'F&B revenue' WHERE "systemKey" = 'rev_fnb' AND "name" = 'Meals & À-la-carte';
UPDATE "LedgerAccount" SET "name" = 'Add-on revenue' WHERE "systemKey" = 'rev_addon' AND "name" = 'Add-ons & Experiences';
UPDATE "LedgerAccount" SET "name" = 'Cancellation retention' WHERE "systemKey" = 'rev_cancellation' AND "name" = 'Cancellation & No-show Retained';
UPDATE "LedgerAccount" SET "name" = 'F&B purchases' WHERE "systemKey" = 'fnb_purchases' AND "name" = 'Kitchen Ingredients';
UPDATE "LedgerAccount" SET "name" = 'Repairs & maintenance' WHERE "systemKey" = 'repairs' AND "name" = 'Repairs, Maintenance & AMCs';
UPDATE "LedgerAccount" SET "name" = 'Staff payables' WHERE "systemKey" = 'staff_payable' AND "name" = 'Staff Payable (reimbursements)';

-- Days close after the daily cash closing: nothing may be posted on or before the lock date.
-- (Corrections are reversals dated on an open day.)
CREATE OR REPLACE FUNCTION app.fn_books_day_open() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE locked date;
BEGIN
  SELECT le."booksLockedThrough" INTO locked FROM "LegalEntity" le WHERE le."id" = NEW."legalEntityId";
  IF locked IS NOT NULL AND NEW."effectiveDate" <= locked THEN
    RAISE EXCEPTION 'the books are closed up to %; post on a later date', to_char(locked, 'DD Mon YYYY')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER je_day_open BEFORE INSERT ON "JournalEntry" FOR EACH ROW EXECUTE FUNCTION app.fn_books_day_open();

CREATE INDEX "JournalLine_org_unit_idx" ON "JournalLine" ("organizationId", "unitId") WHERE "unitId" IS NOT NULL;
CREATE INDEX "JournalEntry_source_idx" ON "JournalEntry" ("organizationId", "sourceType", "effectiveDate");

-- The balance check runs at commit as whoever committed. A manager now sees only money-account
-- lines (statements), so the check must see every line: run it as its owner.
CREATE OR REPLACE FUNCTION app.fn_entry_balanced() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
