-- Reporting views run with the caller's privileges (security_invoker), so RLS and grants
-- on the underlying tables apply. Only roles with books access are granted SELECT.

-- Cash-basis P&L by legal entity, property dimension, month and account (G-S08).
CREATE VIEW app.v_pnl_cash_monthly WITH (security_invoker = true) AS
SELECT je."organizationId",
       je."legalEntityId",
       jl."propertyId",
       to_char(je."effectiveDate", 'YYYY-MM') AS month,
       la."id"   AS "accountId",
       la."code" AS "accountCode",
       la."name" AS "accountName",
       la."type" AS "accountType",
       CASE WHEN la."type" = 'INCOME' THEN sum(jl."creditPaise" - jl."debitPaise")
            ELSE sum(jl."debitPaise" - jl."creditPaise") END AS "amountPaise"
  FROM "JournalLine" jl
  JOIN "JournalEntry" je ON je."id" = jl."journalEntryId"
  JOIN "LedgerAccount" la ON la."id" = jl."accountId"
 WHERE la."type" IN ('INCOME', 'EXPENSE')
 GROUP BY 1, 2, 3, 4, 5, 6, 7, 8;

REVOKE ALL ON app.v_pnl_cash_monthly FROM PUBLIC;
GRANT SELECT ON app.v_pnl_cash_monthly TO ff_owner;
