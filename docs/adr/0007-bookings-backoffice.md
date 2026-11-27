# ADR-0007: Bookings back-office — offline bookings, maker-checker money, deposits, tasks

Status: accepted (19 Nov 2026)

## Context

Managers (and the Owner) need one place to take phone, walk-in, WhatsApp, OTA and corporate bookings on the website's pricing engine, run each stay from confirmation to closing, and handle the money: payments in every mode, refunds, extras and damages, and a refundable security deposit. The brief fixes one invariant: **due = total − net payments, always; the deposit is never counted as revenue.**

## Decisions

1. **`/manager` is its own area**, guarded like `/admin` and `/staff` (proxy + `defineOp` per page). Managers land on it after sign-in; the Owner reaches it from the admin sidebar. Ops live in `src/server/bookings/backoffice.ts` (run as the staff member under RLS). Money writes live in `src/server/bookings/backoffice-money.ts`: each is a guarded op that first proves through RLS that the caller can see the booking, then writes as the system, because managers have no write access to the books. Every write is audited as the staff member.
2. **Offline bookings use the online path.** `priceStay` → `assertBookable` → `saveQuote` (frozen) → `placeHold` with the real `source`, `channel` and `channelRef`. OTA bookings are priced on the OTA channel and corporate on the corporate channel. Manual discounts need a reason and are capped for managers by `managerDiscountCapBp` (C11).
3. **Four payment options.**
   - Record now: a `PENDING_VERIFICATION` receipt.
   - Razorpay payment link: confirmed by the webhook.
   - Hold: up to 24 h.
   - On account: new plan `ON_ACCOUNT`, `requiredUpfrontPaise = 0`, confirmed at once. Only OTA and corporate bookings can use it.
4. **Maker-checker for offline money.**
   - Cash, UPI, bank, card, cheque and OTA-payout receipts count only once VERIFIED by a different person (the DB constraint and the op both check this).
   - Verification posts the journal (Dr cash/bank, Cr revenue + GST suspense, or Cr 2030 for a deposit) and re-settles the booking, which may confirm it.
   - Cash must go to a cash-in-hand account and everything else to a bank account. A caretaker sees only their own cash account.
   - References (UTR) can't be reused.
5. **The ledger model behind the invariant.**
   - Charges sit on two folios: STAY (from the frozen quote) and EXTRAS (manual charges and damages).
   - Bill receipts are allocated to their folio.
   - Deposit receipts are allocated with no folio and credited to the new account **2030 Security Deposits Held** (LIABILITY / SECURITY_DEPOSIT, seeded and added by migration for existing entities).
   - Applying a deposit to damages adds an allocation from the deposit receipt to EXTRAS and a `DEPOSIT_APPLIED` journal: Dr 2030, Cr revenue + GST.
   - Deposit refunds debit 2030.
   - `bookingLedger()` is the single source: `total = stay + extras charges`, `netPaid = verified folio allocations − succeeded refunds of bill receipts`, `due = total − netPaid`. `Booking.balanceDuePaise = max(0, due)`.
   - A trigger enforces that deposits can be applied only to EXTRAS and that bill receipts always have a folio. The confirmation gate counts only STAY allocations.
6. **Cancelled and no-show stays are re-billed.** Settling a CANCELLED or NO_SHOW booking voids its stay lines and writes one `CANCELLATION_FEE` line equal to what is kept after refunds. It is recomputed after every refund, so a fully refunded cancellation shows ₹0 total and ₹0 due. The line carries 0% GST until the tax treatment of retained amounts is decided (DEC-02/03).
7. **Status actions.**
   - Confirm: only once the up-front amount is verified; the error says what's missing.
   - Check in: from the check-in date.
   - Check out: cancels future meals; issues the tax invoice when allowed (ADR-0005 §10).
   - Close: requires due = 0, nothing in credit, no deposit held or pending; closes the folios.
   - No-show: from the check-in day; releases the dates and retains the advance (B10).
   - Cancel: reuses the staff cancel with the policy refund pre-filled and overridable with a reason.
   - Status changes are written to the status history, which with the audit log forms the timeline.
8. **Modify** re-prices through `priceChange` / `applyChange` (ADR-0005) and adds staff-only moves:
   - another home, checked for occupancy and re-claimed atomically;
   - another meal plan;
   - a discount with its reason.

   The difference is shown before saving. The before/after snapshot fires the "what changed" alerts (ADR-0006). A no-show or cancellation now also counts as a change for those alerts.
9. **Tasks from bookings.** `syncBookingTasks()` runs on confirm, change, check-in/out, cancel and no-show. It is idempotent through `occurrenceKey` and cancels tasks that no longer apply.
   - `ROOM_PREP` per home, check-in −2 h, housekeeping.
   - `ADDON_SETUP` for caretaker add-ons: decor before arrival, others 18:30.
   - Kitchen add-ons at 19:00.
   - `TURNOVER_CLEAN`, check-out +2 h.

   Tasks are assigned to a role (`Task.assigneeRole`) and show on that role's task list and the manager's board.
10. **Guest sign-in on confirmation.** Staff-made bookings have no OTP step, so `settleBooking` now ensures the guest login when a booking confirms. Online bookings already had one.

## Overrides of PLAN (flagged per §0)

- **Security deposits (D7 / Q38 default "Off")**: built because the brief asks for them. A deposit is asked per booking (default ₹0), so the feature stays off until someone enters an amount.
- **No-show (T13)**: PLAN has a job flag it the day after arrival for a manager to confirm. Here the manager marks it from the check-in day. No job yet.
- **Check-in (T8)**: the "unit READY" and "paid" preconditions are not enforced. The caretaker's Today board still shows what's owed. Enforce once housekeeping inspections (E-S03) are in daily use.
- **Check-out (T9)**: allowed with extras unpaid. Closing (T10) is what requires everything settled, so damages found after the guest leaves can still be billed.

## Consequences

- Tests: `tests/integration/backoffice.test.ts` (15 cases, 2038 dates plus "today") checks the invariant independently from raw rows after every money step. It also checks that deposit journals touch only 2030 and cash and never move revenue until applied. Plus status actions, maker-checker, duplicate references, task idempotency, OTA/corporate/payment-link flows, modify, cancel, no-show, and that the kitchen sees no money.
- Not done here:
  - Retained cancellation money still sits in the revenue account it was received in (no reclass to 4050; books module).
  - Undo check-in/out (PLAN U1) is not built.
  - Payment links for an extras balance after check-out use the guest portal's pay-balance flow, which covers the stay only.
