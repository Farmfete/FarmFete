# ADR-0006: Notifications — event bus, templates, send log, staff alerts

Status: accepted (19 Nov 2026)

## Context

Guests need a journey of messages (enquiry → after the stay) by email and WhatsApp. Staff need new-booking alerts, "what changed" alerts they acknowledge (escalated if they don't), and a morning digest. Every send must be logged, and templates must be editable in Admin.

## Decisions

1. **Transactional outbox as the event bus.** `emit(db, event)` writes an `OutboxEvent` in the same transaction as the change.
   - The dispatcher claims events with `FOR UPDATE SKIP LOCKED` and turns each into `Notification` rows (the send log) exactly once. Dedupe keys make re-emits harmless.
   - The sender marks a row in flight (`UNKNOWN`) before calling a provider. A crash mid-send is never retried automatically: no double sends after a restart (PLAN TEST-15).
2. **Templates = built-in defaults + versioned overrides.**
   - Defaults live in `src/lib/notify/templates.ts`. Admin saves create `NotificationTemplate` versions; on/off is per template per channel.
   - Rendering uses mustache-lite (`{{var}}`, `{{#var}}…{{/var}}`, `{{^var}}…{{/var}}`) plus a little markdown for email, wrapped in a single React Email layout.
   - Unknown variables are refused at save.
3. **Channels.**
   - Email: Resend.
   - WhatsApp: the Meta WhatsApp Cloud API. PLAN Q24 answered "Cloud API through whichever BSP you already broadcast with", so the adapter speaks Cloud API, and another provider is one adapter.
   - SMS fallback: Twilio, the account Supabase OTP already uses.
   - Staff push: Web Push (VAPID) to the PWA.
4. **WhatsApp only on Meta-approved templates.** Approval status is synced from the WABA. If WhatsApp can't send (not approved, provider error, delivery failure reported by webhook), the guest gets the email, or an SMS when there's no email. No SMS is sent on top of an email that already went. Staff fall back to SMS only for acknowledge-required alerts and escalations.
5. **Guests get email *and* WhatsApp.** This follows the new brief and supersedes F2 [C] "guests WhatsApp only".
6. **"What changed" alerts.**
   - A snapshot of the booking (dates, party, ETA, meal plan, per-meal diet counts, dietary needs, add-ons, amount due) is taken before and after:
     - approved changes,
     - the pre-arrival form,
     - cancellations.
   - Each field change maps to the roles it affects. Each person gets one in-app alert (acknowledge required) plus WhatsApp and push.
   - Kitchen copies drop money fields.
   - Unacknowledged after `GuestInfo.alertEscalationMinutes` (default 60) → a `staff.escalation` event to managers (to the owner when the alert was the manager's), once.
   - Amount-due changes come from re-pricing and refunds. Ordinary payments update the caretaker's balance and the guest receipt but don't raise acknowledge alerts.
7. **Digest.** Hourly job; at `digestHour` (default 8) each staff member gets their role's digest once per day: in-app, WhatsApp, and email for owner/manager. Kitchen gets meals, caretaker gets collections. This replaces the PLAN's 21:30 owner digest with the brief's 8 am per-role digest.
8. **Journey timing.**
   - T−7 uses the property's balance-link days, and the Razorpay link is created then. T−3 uses the first reminder day and is sent only if something is pending. T−1, check-in day at check-in time, and check-out +1 at 10:00.
   - The separate balance-reminder messages from ADR-0005 are folded into this journey.
   - The arrival form still opens 5 days before check-in (ADR-0005), so the T−7 message says when it opens.
9. **Marketing.** Off by default (Guest info switch + per-template switches). Respects opt-out: the unsubscribe link (HMAC token) and a WhatsApp "STOP" record `ContactConsent` WITHDRAWN. Skips are logged with the reason.
10. **Access.**
    - Staff read only their own alerts (RLS `readOwn`). Acknowledging and push registration are narrow system writes after the guard (`src/server/notify/staff-alerts.ts`).
    - Guest-facing info (Wi-Fi password, caretaker number) lives in `GuestInfo`, which is staff-only, not in public site settings.
11. **Webhooks.**
    - WhatsApp: verify-token handshake and an `X-Hub-Signature-256` check. Statuses never move backwards.
    - Resend: Svix signature with a 5-minute replay window.

## Consequences

- Before launch, the owner must:
  - submit the WhatsApp templates to Meta;
  - verify the sending domain in Resend;
  - register an Indian DLT sender for SMS;
  - generate VAPID keys;
  - fill in Guest info.
- Until then email covers guests and in-app covers staff.
- Hindi/Marathi templates use the same tables (`locale`); only English is seeded.
