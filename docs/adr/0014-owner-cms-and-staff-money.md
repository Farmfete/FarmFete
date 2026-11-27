# ADR-0014: Owner-controlled website, guest pricing, and caretaker money

Status: accepted · 2026-11-27 · Amends ADR-0004 (public website), ADR-0005 (guest sign-in codes), ADR-0008 (staff panels) and ADR-0011 (accounts).

## Context

The owner's change list (Nov 2026) asked for four things:

- every piece of website content, every photo, price and theme editable from the admin, with no code changes;
- new guest pricing per home;
- working SMS sign-in codes;
- a caretaker portal whose cash and spending reach the owner's books through a manager layer.

## Overrides flagged (PLAN §0)

| Was | Now | Why |
|---|---|---|
| Site look fixed in code (ivory and green, Young Serif) | A **theme per property** (`SiteSettings.theme`): 10 colour roles, heading, subtext and body fonts, corners, heading case. New properties default to **black and white**. FarmFete is set to **FarmFete green** (dark green and white) by data step `100_cms.sql`. | The brief asked for a black-and-white default, per-property themes for future owners, and dark green and white for FarmFete. |
| Button and menu text in code | **Labels** (`SiteSettings.labels`), stored only where they differ from the default, with `{placeholders}` checked on save. "stay" → "Stay"; "Free for your group" → "Available for your group". | Brief items 1.3, 1.4 and 1.10. |
| Extra-guest charge per adult; children 5–9 at the child rate | **Per extra guest per night**, at the same amount for adults and counted children: 2BHK ₹1,000, 3BHK ₹1,500, Entire Farm ₹0 (20 included). Under-5s still don't count. | The brief gives one figure "per extra guest". **Per night** is our reading: the brief doesn't say. If it is meant per stay, change the figures in Admin → Pricing; there's no code change. |
| 2BHK and 3BHK capacity (seed 6 and 10; Entire Farm base 12) | The Vanity 4/6, Papa's Villa 6/12, Entire Farm 20/20 (data step matched on unit slug) | Brief 2.1. Editable in Admin → Units. |
| Caretaker cash count compared with posted and pending receipts | It also subtracts spends from the box waiting for approval and handovers not yet confirmed | Otherwise a caretaker who spent or handed over cash today showed as short. |
| Unexpected errors in forms were rethrown, with no error screens | `runForm` logs the error with a reference and shows a plain message. Every area has an `error.tsx`. Prisma transactions default to 10 s to get a connection and 20 s to finish, up from 2 s and 5 s. | This is the likely cause of the "cash count page crashes after saving" report. We couldn't reproduce it locally. In production, with the server far from the database, the count's nested system transaction can overrun Prisma's 5 s default. Before this change, any such failure took the whole screen down. |
| Caretaker tabs: Guests, Tasks, Cash, Help, Me | Guests, **Rooms**, Tasks, Cash, Me; Help is under Me | Room readiness needed a tab, and there's room for five at most. |

## Decisions

- **Page sections** (`PageSection`) let the owner add text, a photo, a gallery, photo with text, or a button band to any page. That covers each home, experience and event, which now have their own pages (`ContentItem.slug`, `longBody`, `galleryIds`). Photos come from one library or a new upload. Anonymous visitors see only published sections (RLS).
- **Logos**: SVG, PNG or WebP. An SVG with scripts, foreign objects, event handlers or external `<use>` is refused. The symbol (square, at least 256 px) becomes the favicon and phone icon.
- **Homes**: the BHK label, headline, price line and a free-form room list (any villa shape) are on the unit. When the price line is blank, the site shows the lowest rate from Pricing.
- **SMS**: Supabase's Send SMS hook → `/api/webhooks/supabase-sms` (Standard Webhooks signature, 5-minute window) → MSG91 Flow API. DLT registration of the sender and the template is a precondition. Email codes stay with Supabase; set its SMTP to Resend.
- **No email-only checkout.** Checkout still requires the phone code. The booking's contact is matched by phone, so accepting an unverified phone with a verified email could attach a booking to someone else's guest portal. If SMS is down, guests can still send a booking request or WhatsApp.
- **Razorpay** keys stay in the environment only. Admin → Property → Connections shows whether each service is off, in test mode or live, plus a checklist and the last online payment. It never shows a key.
- **Manager layer**: the MANAGER role gains `cash.handover.ack`. A new chart account, **Cash with manager (1012)**, is assigned to the first manager automatically.
  - Caretaker spends (`submitSpend`): bill photo, category, home, and paid from the cash box, own money, business UPI or shop credit. They wait for a manager; the manager can't approve their own. `approveExpense` posts them through `postExpense`, so they appear in the P&L, by-home profitability and the dashboard.
  - Handovers (`handOver`): the giver can never confirm their own. They post through the new `postHandover` (Dr receiver's cash, Cr giver's) only when the receiver confirms. "Amount is different" marks the handover disputed.
  - Room reports (`RoomReport`): "not ready" needs a note and can carry up to 6 photos, and alerts managers. A manager marks it fixed; the caretaker can't close it.
  - Everything waiting is on Approvals: `/staff/approvals` for managers, also in the owner's admin menu.
- **Dashboard**: an expense overview for this month and last month, by category, by home and by person, with spends waiting and the five biggest. It comes from the books and loads in its own stream so the rest of the page doesn't wait.
- **Reports speed**: each report runs 8–46 queries in sequence (the dashboard runs 91). Every query pays the server↔database round trip, so the hosting region decides speed. `vercel.json` pins `bom1`, which must match the Supabase project's region (Mumbai). Locally every report takes under 150 ms.

## Open

- The ₹63,602 Entire Farm booking (total with GST) still needs its inputs (dates, guests, meal plan, add-ons) before it can be a golden test. The new rules don't change the Entire Farm price.
