-- Staff panels: closing cash counts add up; an incident always says what happened.
ALTER TABLE "CashCount" ADD CONSTRAINT cc_variance CHECK ("variancePaise" = "countedPaise" - "expectedPaise");
ALTER TABLE "CashCount" ADD CONSTRAINT cc_counted_nonneg CHECK ("countedPaise" >= 0);
ALTER TABLE "Incident" ADD CONSTRAINT inc_description CHECK (length(btrim("description")) >= 3);
