# ADR-0005: Guest booking flow, payments and the guest portal

Status: accepted (19 Nov 2026)

## Context

Guests book and pay online, pay the balance before arrival, and manage their stay in a portal. The brief asks for a 4-step mobile checkout, Razorpay Orders plus a webhook that confirms bookings and posts to the ledger, scheduled balance collection, refunds from admin, a pre-arrival form, change requests, cancellation and PDF invoices.

## Decisions

1. **The advance confirms the booking.** This replaces the earlier rule (answers B3/B5) that bookings need 100% paid before confirmation. The new brief asks for an advance or full payment. `Property.advancePercentBp` defaults to 3000 (30%), and 0 means full payment only. Checkout stores `Booking.paymentPlan` and `requiredUpfrontPaise`. The database confirmation gate (`app.fn_booking_fully_paid`, replaced in migration `20261122090000_guest_booking`) now requires verified payments of at least that amount. Staff-made bookings leave the field null and keep the 100% rule.
2. **Razorpay, behind an adapter.** PLAN D1 left the gateway open. This brief names Razorpay. `src/server/payments/gateway.ts` defines the interface (orders, order payments, payment links, refunds). Tests use a local stand-in that speaks the same HTTP API and signs webhooks with the real HMAC.
3. **Only Razorpay confirms money.**
   - Webhook signatures are checked over the raw body before parsing.
   - A forged request is rejected and never stored, so a forger can't block a real event by claiming its id.
   - Each `x-razorpay-event-id` is processed once, in the same transaction as its effects.
   - Receipts are unique per payment id, so `order.paid` and `payment.captured` for one payment count once.
   - The browser callback's signature is verified, but it only triggers a server-to-server check (`GET /orders/:id/payments`).
   - A reconcile job covers lost webhooks.
4. **Holds and late payments.**
   - The 15-minute hold starts when the guest proceeds to pay. A failed or dismissed payment releases it at once as `HOLD_EXPIRED`, not `CANCELLED`, so a retry that still succeeds can confirm.
   - A late payment re-claims the dates under a savepoint. If they are taken, the booking becomes `PAYMENT_CONFLICT` and a manager is alerted. The money is recorded and there is no automatic refund (PLAN T6).
5. **Ledger (cash basis, PLAN §4.3).**
   - Receipt: Dr 1030 Gateway clearing; Cr 4010 accommodation / 4030 food / 4040 add-ons (new seed account), split by what was sold; Cr 2015 GST suspense (DEC-03).
   - Refund: the mirror entry, booked when `refund.processed` arrives.
   - Journal, receipt and invoice numbers come from locked counters that continue from existing history.
6. **Refund submission stays a manager's act (D5/D6).**
   - Admin refunds, approved cancellations and approved price drops go to Razorpay immediately, keyed by a submission key (`X-Refund-Idempotency`).
   - A guest's self-cancellation under an *approved* policy cancels at once. Its refund waits (`APPROVAL_REQUIRED`) until a manager sends it.
   - While the cancellation policy is only proposed (DEC-04, the current state), a guest's cancellation becomes a request.
   - Policy tiers mean "at least N days before check-in". The guest keeps what they paid above the retained share and is never charged on cancellation.
7. **Guest writes.**
   - Guests only *read* through their own role (RLS).
   - Their changes are made by narrow system functions (`src/server/guest/self-service.ts`) after the guard has signed them in and RLS has shown the booking is theirs. Each change is audited as the guest.
   - New guest read predicates cover Property, MealPlanDef and the guest's own ID documents.
8. **Caretaker sees what's owed.** The caretaker can't read receipts, so `Booking.balanceDuePaise` is maintained by the payments code. Kitchen still has no access to money columns.
9. **Phone OTP** uses Supabase SMS with `shouldCreateUser: true`. The verified number in the session is what `startCheckout` trusts, never the request body. Verifying also links the guest login to the contact, so the portal opens without a second code.
10. **Invoices.**
    - The PDF is a GST TAX INVOICE (numbered `INV/<FY>/NNNN`, with SAC codes and a CGST+SGST or IGST split) only when the seller is registered *and* the tax profile is APPROVED. It is issued once after check-out and re-printed identically.
    - Otherwise the PDF is a "bill of stay" marked as not a tax invoice.
    - Payment receipts are always available.
11. **Pre-arrival.**
    - The form opens 5 days before check-in (property setting; the user's brief overrides PLAN T7's 3 days) and closes at check-in.
    - ID files go to private storage (never served publicly) and are deleted 120 days after check-out (PLAN §9; DEC-05 may change this).
    - Each save re-plans meal diet counts and allergies on the kitchen board and alerts the manager, caretaker and kitchen in-app (delivery is Prompt 6).

## Consequences

- If payments aren't configured (no Razorpay keys), `/book` falls back to the booking-request flow.
- Not done here:
  - Retained cancellation money is not reclassified to 4050; it stays in the revenue account it was received in. That is left to the books module.
  - Cash or bank refunds of offline receipts are manual.
- Jobs:
  - `payments-reconcile` every 5 minutes.
  - `balance-collector` and `pre-arrival` daily (`vercel.json`, or `npm run worker`).
