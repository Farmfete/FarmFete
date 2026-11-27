# ADR-0012: Owner dashboard, reports and the monthly owner report

Status: accepted (20 Nov 2026)

## Context

The Owner needs one page that shows how the month is going against last month and last year, nine reports with comparisons and exports, and a PDF by email each month. The brief requires every number to reconcile with the ledger and the bookings tables, under test.

## Decisions

1. **One definition per number** (`src/server/insights/metrics.ts`). The dashboard, the reports, the monthly PDF and the tests all call these functions.
   - **Money comes from the ledger** (ADR-0011):
     - Revenue and profit = income and expense movements in the period (the P&L).
     - Collections = verified receipts, excluding deposits.
     - Cash and bank = cash, bank and Razorpay settlement balances.
     - Deposits held = the 2030 balance.
     - Refunds pending = refunds not yet done.
     - **Dues** = each live booking's bill − verified payments + refunds of them. This is the bookings-ledger rule, computed in one SQL query. The stored `balanceDuePaise` turned out to be stale for in-house extras, so it isn't used for totals.
   - **Stays come from bookings and bill lines**, per night:
     - Nights sold = physical home-nights held by live bookings. Entire Farm counts in each home it covers, so occupancy can't exceed 100%.
     - Available = homes × days − maintenance / owner blocks.
     - Room revenue = accommodation, extra-guest, early/late and discount lines dated on those nights.
     - ADR = room revenue ÷ nights sold; RevPAR = room revenue ÷ nights available.
     - Weekend = Friday and Saturday nights. Season = the highest-priority property-wide season covering the night.
   - **Funnel** (dashboard): each step is counted in its own period — visitors, queries received, quotes sent (`quotedAt`), bookings confirmed (`confirmedAt`). Conversion = step ÷ previous step. Anonymous WhatsApp taps nobody wrote from are not queries; they are shown separately as taps.
   - **Funnel report** (report 1): a cohort — queries received in the period and what became of them (quoted, booked, lost; median first reply). The two views answer different questions, and both are labelled on screen.
   - Lead time = check-in − confirmation date. Cancellations count by `cancelledAt`.
2. **Website visitors are counted first-party.**
   - New model `SiteVisit`: one row per browser per day. It holds the `ff_vid` cookie id, a source (campaign `utm_source`, else gclid → Google CPC, fbclid → Facebook / Instagram, else referrer host → Google / Bing organic, Instagram, Facebook, WhatsApp, other site, else direct), the landing path and a page count.
   - The beacon comes from the public layout (`/api/track/visit`). It respects Do Not Track, skips bots and is rate-limited.
   - No IP or user agent is stored. GA4, if configured, stays separate.
   - The seed adds about 13 months of sample visits.
3. **Dashboard periods**: whole calendar months — this month, last month, the same month last year. Ledger figures for this month run to today (nothing is posted ahead). Stay figures for this month include the nights already on the books for the rest of the month.
4. **Reports** (`insightReport`, books.read): each has headline figures for every compared period, its tables and its charts.
   - Comparisons: previous period and/or same period last year. For a financial year these are the same, so it is shown once.
   - P&L and cash flow reuse ADR-0011's reports. Revenue by booking type reuses its profitability report.
   - Ops call other ops inside the same transaction with `defineOp(...).within(ctx)`, which re-checks the inner rule.
5. **Exports**: one table model feeds the screen, Excel (one sheet per table, numbers kept as numbers, ₹ / % formats) and PDF (pdf-lib, A4 landscape). Rows can carry their own number format, so headline comparisons can mix ₹, % and counts.
6. **Charts** (Recharts, client components). They use the validated reference palette: blue for a single series; blue / orange / aqua for up to three (validator: all checks pass in light and dark). Light-mode aqua is under 3:1 contrast, so every chart sits beside its table.
   - Marks are thin with rounded data ends, the grid is recessive and there is one axis. Legend text is in ink, there is a legend whenever there is more than one series, and a tooltip on hover.
   - The 30-night strip shows weekends at full strength and weekdays lighter, with homes taken and revenue on the books in the tooltip.
   - Each chart's `aria-label` carries its values.
7. **Monthly owner report** (`ownerMonthlyReport`, job `owner-report`).
   - From the 2nd (IST), last month's report is emailed as a PDF to every active Owner. It is built as the first Owner, through the guard.
   - Sent once per organisation per month (`ReportDispatch`). A failure is recorded and retried on the next hourly run.
   - Contents: the month at a glance (against the month before and last year), P&L, revenue by stream and direct vs OTA, occupancy by home and weekday/weekend, queries by source and lost reasons, money held and owed, dues ageing, reviews.
   - Downloadable for any month at `/admin/reports/monthly`.

## Points to note

- **Dues come from bills and payments, not `Booking.balanceDuePaise`.** The two can differ for in-house extras added without a settlement. The bookings list still shows the stored field.
- **The Pricing realisation report uses the rate card per booked unit and night** (Fri / Sat / Sun rates where set). Extra-guest, meal and seasonal adjustments are not part of "rack", so realisation over 100% is possible in peak seasons.
- **Discounts and price overrides by user** are attributed to whoever created the booking; website bookings show as "Website (pricing rules, promo codes)". An override is a quote with an override reason.
- **"Alerts on time"** = acknowledged within the property's escalation window (Messages → Settings, default 60 min). "Tasks on time" = submitted by the due time.
- The old `/admin` overview op is kept for the access tests; the page now shows the dashboard.

## Consequences

- Migration `20261129090000_insights`: `SiteVisit`, `ReportDispatch`, and indexes for the per-period counts. The accounts migration is frozen.
- New dependency: `recharts`. New job: `owner-report`, hourly (vercel.json).
- Admin nav: Dashboard, Reports.
- Tests: `tests/integration/insights.test.ts` (12 cases). Every figure is recomputed from the tables in plain SQL:
  - Revenue = P&L = income lines; profit = P&L net; collections = receipts.
  - Cash and bank = ledger; deposits = ledger = Σ bookings' held deposits; dues = Σ bookings' own ledgers.
  - Nights and room revenue = bookings × nights and bill lines; ADR and RevPAR = their ratios; confirmations.
  - Visitors, queries, channel splits, reviews, today's arrivals, the next 30 days.
  - Report totals tie to their parts. All 9 reports export to Excel and PDF.
  - The monthly email: not on the 1st, sent on the 2nd, not again; its figures equal the ledger and bookings.
  - Visit source rules and one row per browser per day. Owner-only access.
  - The suite is at 599 passing.
- Not done:
  - Funnel attribution across steps for the same person (a visitor who later phones isn't linked).
  - Forecasts / budgets.
  - Per-user scheduling of other reports.
