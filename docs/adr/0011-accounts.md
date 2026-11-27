# ADR-0011: Accounts — accrual books, cash closing, reconciliation, P&L and reports

Status: accepted (20 Nov 2026)

## Context

The books existed (double entry, immutable entries, a balance trigger), but they ran on a cash basis: a receipt credited revenue when the money arrived. GST sat in a suspense account. Only the Owner could see the books. The brief asks for accrual accounting with a full chart of accounts. Payments before a stay are Guest advances, and revenue is recognised at check-out by income head. Razorpay fees, OTA commission and receivables must be posted. Days lock after cash closing and corrections happen only by reversal. It also asks for the Owner's reports and a Manager role for expenses, cash closing and statements.

## Decisions

1. **One chart, in code** (`src/lib/books/chart.ts`).
   - It is seeded per legal entity. Each account carries a fixed `systemKey`, which the posting rules use. Missing accounts are created on first use (`ensureChart`), and an hourly job does the same.
   - The Owner can rename, renumber, add and switch off accounts. Accounts the rules depend on can't be switched off, and an account with a balance can't be switched off either.
   - Besides the brief's list, the chart adds: Suppliers payable (bills on credit), Owner's capital / drawings / retained earnings (opening balances), Fixed assets / Accumulated depreciation / Depreciation (the optional P&L line), and Misc. for cash shortages.
2. **The posting rules live in one library** (`src/server/books/post.ts`).
   - **Receipt** (stay or extras), before or during the stay: Dr cash / bank / Razorpay settlement, Cr **Guest advances**.
   - **Check-out, cancellation or no-show**: Dr Guest advances, Cr income heads from the bill's lines. The head comes from the line kind (accommodation → room/stay, or day-picnic for `DAY_EVENT` bookings; meals and à-la-carte → F&B; add-on; event; extra guest; cancellation fee → cancellation retention; damage → other). The home comes from the booking's units, split evenly; GST goes to **GST payable**, tagged with its rate.
   - **Recognition is computed, not accumulated.** Each run posts the difference between the bill and what is already recognised for that booking, under an advisory lock, so it is idempotent. It runs at check-out (back office and caretaker), at the end of every `settleBooking` (payments, refunds, deposit use, cancellation, no-show), and from an hourly sweep. A late damage charge, or a refund after cancelling, corrects the books with a dated adjustment.
   - **Cancelled and no-show bookings** recognise only the retained line, less any refund still in progress.
   - **A booking's Guest advances balance** = paid − refunded − recognised. A credit balance is money held. A debit balance means the guest owes; the balances card shows the two separately.
   - **Deposits**: Dr money, Cr Security deposits held. Applied to a bill: Dr deposits, Cr Guest advances. Refunded: Dr deposits, Cr money. Never income.
   - **OTA bookings** at check-out: Dr OTA receivable (what the OTA still owes, less commission), Dr OTA commissions, Cr Guest advances.
     - Commission is the booking's own figure (`Booking.channelCommissionPaise`) or the channel's default rate on the stay before GST (`LegalEntity.otaCommissionBp`).
     - The defaults are placeholders: Airbnb 15%, Booking.com 18%, MakeMyTrip 20%. The Owner edits them.
     - The payout is a transfer from OTA receivables to the bank.
   - **Razorpay payouts** (settlement report upload): Dr bank (net), Dr Payment gateway fees (per booking, from the payment id; Razorpay's fee includes its GST), Cr Razorpay settlement (payments less refunds in the payout). Each payout is posted once, keyed by settlement id.
   - **Expenses**: Dr the category (and home, if given), Cr cash / bank, Staff payables (paid personally) or Suppliers payable (on credit). A manager's or the Owner's own entry posts at once, with a bill photo or a reason for having none. Kitchen and caretaker submissions post when approved, by someone other than the person who spent.
3. **Corrections only by reversal.**
   - Entries were already immutable (DB trigger). `reverseEntry` (Owner) posts a mirror entry linked by `reversesId`, dated on an open day. It works once per entry, and a reversed expense becomes VOID.
   - Receipts, refunds and revenue are corrected where they came from (payments, the bill), not reversed by hand.
   - Manual entries (Owner) cover opening balances, depreciation and other corrections. They must balance, and can never touch Guest advances.
4. **Daily cash closing locks the day.**
   - The manager enters the counted cash for every cash account against the books' figure through that day. The caretaker's blind count is prefilled.
   - A difference is posted that day: short → Misc., over → Other income. The Owner is alerted.
   - `LegalEntity.booksLockedThrough` moves to that day. A DB trigger refuses any entry dated on or before it.
   - Closing is refused while cash payments or cash expenses for the day are still unverified, so the expected figure is final.
   - System postings with a closed date (a late webhook) move to the first open day. Screens refuse closed dates.
   - The Owner can reopen from a date, with a reason (audit-logged).
5. **Access.**
   - New permission `books.statements` (Manager).
   - RLS lets it read journal lines of ASSET / LIABILITY accounts only, so a manager can never read income or expense lines.
   - Reports, transfers, reconciliation, the chart and reversals are `books.read` / `books.manage` (Owner).
   - Because a manager now sees only part of an entry, the balance trigger runs as SECURITY DEFINER; otherwise it would wrongly fail at commit.
   - **The books are written inside the caller's own transaction** (`asSystem` in `src/server/books/system.ts`: RESET ROLE, then restore), so a check-out and its revenue entry commit together. Only the posting library may use it, and a guard-coverage test enforces that.
6. **Bank reconciliation.**
   - CSV statements are read whether they come from HDFC, SBI or other banks. Preambles are skipped, and dates are read day first in several formats. Debit/credit columns or a signed amount are both handled.
   - Lines already imported are skipped, by hash per account; the same file twice is refused.
   - Auto-match needs an equal amount. Score: +40 for a reference or UTR found on both sides (statement ref or narration vs receipt UTR / payment id, transfer reference, entry memo), +20 same day, +10 within two days. A match is made automatically at a score of 80+, or 60+ when it is the clear best. Others are suggested.
   - Manual match accepts several book lines that add up. A line can be marked "not for the books" with a reason. The screen also lists book lines not yet on any statement, and compares the bank's closing balance with the books.
7. **Reports** (Owner, from the journal):
   - **P&L** for a month, quarter (Indian FY: Q1 = Apr–Jun), FY Apr–Mar or custom dates, compared with the previous period and the same period last year (for a year these are the same, shown once). Lines: revenue by head; less direct costs (direct cost, OTA commission, gateway fee subtypes) → gross profit and GM %; less operating expenses → EBITDA and margin; less depreciation (optional) → net profit; % of revenue per line.
   - **Trial balance**.
   - **Cash flow**, direct method. Cash = cash, bank and Razorpay settlement. Each money entry is split by its other side; moves between own accounts net to nothing; it reconciles opening to closing.
   - **GST summary**: output GST by month and rate, as recognised, with taxable revenue, GST paid (transfers to GST payable) and the running balance.
   - **Profitability by home**: lines tagged to a home, or to a booking's homes; shared costs shown and spread by revenue share.
   - **Profitability by booking type**: website, offline direct, referral, corporate / agent, OTA, day picnic / event.
   - Export: one table builder (`reportTable`) feeds the screen, **Excel** (exceljs, numbers kept as numbers) and **PDF** (pdf-lib, A4 landscape).

## Overrides and points to confirm (PLAN §0)

- **Accrual replaces cash basis.** PLAN §4.3 and ADR-0005/0007 were cash basis; the brief sets accrual. Receipt, refund and deposit postings now go to Guest advances, and revenue comes only from recognition. Existing tests were updated to accrual.
- **GST timing — please confirm with your CA view.**
  - The books now book output GST when revenue is recognised at check-out, and the GST summary reports it by that month. This replaces the "GST suspense pending the tax-point rule (DEC-03)" account.
  - Under GST, an advance received for services is generally a time of supply when received (CGST s.13: earlier of invoice or payment). So for a registered business, GST on advances may be due in the month the advance arrives, not at check-out.
  - The entity is currently set up as unregistered in the seed, and the rates are placeholders. Before going live as a registered business, decide whether advances should carry GST at receipt. That would mean a "GST on advances" posting and a summary column; the GST lines are already tagged by rate to support it.
- **Managers see statements of money accounts** (PLAN A4 said books were Owner-only). That's the brief's "Manager: statements". Income and expense lines stay Owner-only at the database level.
- **Transfers are Owner-only** (the brief gives the Manager expenses, cash closing and statements). Depositing cash in the bank is therefore the Owner's entry.
- **Cash closing locks the whole books through that day**, not one cash box. It has to be complete for every cash account.
- **Existing ledger history isn't converted.** The migration keys the existing accounts and renumbers the old "Petrol / Fuel" 5050 to 6035 (Diesel / generator), because 5050 is now Guest amenities. Entries posted before this migration stay cash-basis. The system is pre-launch, so the dev and test databases are rebuilt from the seed, which now runs the accrual rules. A live database with real history would need a one-time conversion.
- **Input GST isn't tracked.** Expenses post their full amount (unregistered seller), and Razorpay's GST on fees is part of the fee expense.
- **Default OTA commission rates are placeholders** (see 2).

## Consequences

- Migration `20261128090000_accounts`:
  - `AccountSubtype.GUEST_ADVANCE`; `JournalSource` REVENUE_RECOGNITION, CHANNEL_CLAIM, CASH_VARIANCE.
  - `LedgerAccount.systemKey` (unique per entity), `description`, `bankLast4`.
  - `JournalLine.unitId`; `Expense.unitId`.
  - `LegalEntity.booksLockedThrough`, `otaCommissionBp`; `Booking.channelCommissionPaise`.
  - `CashCount.varianceJournalId`; statement import `kind` / `fileName`; `BankStatementLine.ignoredAt`.
  - The day-lock trigger; the SECURITY DEFINER balance trigger; keys for existing accounts.
  - The reviews migration is frozen.
- New dependency: `exceljs`. New job: `books`, hourly (vercel.json). `/admin/books` redirects to the reports. "Accounts" is in both navs.
- `defineOp` gains `within(ctx, …)`: it runs an op inside another op's transaction and re-checks its own rule. The export uses it.
- Tests: `tests/integration/accounts.test.ts` (16 cases). The trial balance is checked after every scenario, plus a per-entry balance check.
  - The stay lifecycle: P&L revenue = recognised booking revenue, by head, with GST; idempotent recognition.
  - Deposits: received, applied, refunded; never income.
  - Cancellation retention and refunds afterwards.
  - OTA commission and receivable, then the payout.
  - Razorpay payout: net, fees per booking, the Razorpay balance cleared.
  - Expenses: kitchen approval to staff payable; manager entry with bill photo.
  - Cash closing: variance posted, day locked (app and DB), reversal only, reopen.
  - Opening balances and depreciation.
  - Bank CSV parsing (HDFC / SBI), auto-match by UTR, duplicate lines skipped.
  - Periods, P&L structure and margins, cash-flow tie-out, GST = payable from check-outs, profitability, Excel / PDF.
  - Access for manager, caretaker and kitchen.
  - The suite is at 582 passing.
- Not done:
  - GST on advances (see above) and input-tax credit.
  - Bank feeds by API (CSV only).
  - Payroll postings (Salaries & wages is an expense category for now).
  - Fixed-asset register and automatic monthly depreciation (manual entry).
  - Budgets.
  - Matching one bank line to entries on two different accounts.
