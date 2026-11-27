# ADR-0010: Reviews — one-tap guest reviews, low-score alerts, external reviews, analytics

Status: accepted (20 Nov 2026)

## Context

Reviews drive bookings, and a bad stay needs to reach the Owner the same day. Reviews also sit on Google, Airbnb and Booking.com, where we can't pull them by API at this size. The brief asks for a no-login review link the day after check-out, a richer form, a high-score / low-score fork, every review in one place, a working panel, analytics, and each review linked to its booking, client and staff on duty.

## Decisions

1. **The link is the capability.** `ReviewInvite` (existing) holds a sha256 of the token; the token is `<inviteId>.<HMAC(REVIEW_LINK_SECRET, "review:"+inviteId+":"+bookingId)>`, compared in constant time.
   - Valid 60 days and spent after one review; one review per booking.
   - Opens only after CHECKED_OUT / CLOSED. Before that the page says when it will work.
   - `src/server/reviews/public.ts` is a public-system file (allowlisted). It runs as the system and touches only that booking's review. Submission is rate-limited per connection and audit-logged as the guest.
   - The secret falls back to `NOTIFY_SIGNING_SECRET`. Changing it voids links already sent.
2. **Timing.** The guest-journey job sends `journey.thank_you` to bookings that checked out `reviewRequestDelayDays` ago (default 1) with no review. The planner adds `review_link` to the template variables. The guest portal redirects to the same link.
3. **Form and storage.** `Review` gains `source`, `categoryRatings` (cleanliness, food, staff, location, value, amenities; 1–5 each), `nps` (0–10), `mediaIds`, `issueTags`, `unitId`, `reviewedAt`, reply metadata, `lowScoreAlertedAt`, and import fields (`externalId`, `externalUrl`, `importBatchId`, unique per org and source).
   - DB checks cover the ranges.
   - Photos go to private storage and are served to review.read only.
   - Consent defaults to off. With consent the review is AWAITING_APPROVAL; without it, NOT_ELIGIBLE.
4. **Score fork** (thresholds in Settings: low ≤ 3, high ≥ 4).
   - Low: a `review.low_rating` staff alert goes to OWNER_ADMIN and MANAGER immediately. The submit route flushes the outbox rather than waiting for the minute job. A FOLLOW_UP task (HIGH, MANAGER, due in 4 h) is linked as `improvementTaskId`, and the review state is ACTION_ASSIGNED.
   - Otherwise: `review.received` to the manager.
   - Thank-you page: Google for every stay; Airbnb and Booking.com only for guests who booked on that channel (their review systems only accept their own guests).
5. **Staff on duty** is snapshotted into `ReviewStaff` when the review arrives. It includes:
   - who completed check-in or check-out, checked IDs, or did the inspection;
   - assignees of the stay's submitted or approved tasks;
   - anyone who signed in for a shift from 12 h before check-in to check-out.
   - Each row carries a reason. External reviews with a booking code get the same snapshot.
6. **External reviews** are typed in or imported from CSV (review.manage).
   - Headers are matched against common names for each column.
   - Dates: ISO or DD/MM/YYYY.
   - Scores above 5 are halved (Booking.com's 10-point scale) and rounded to 1–5 stars.
   - Booking.com's negative text is kept as "Didn't like: …".
   - Dedupe uses the platform's id or, failing that, a hash of source, author, date, rating and text.
   - A booking code links booking, client, home and staff. If that booking already has our own review, only the client and home are linked (one review per booking).
   - Bad rows are reported by line.
7. **Panel.** Under review.read (Manager and Owner), at `/manager/reviews`, in both navs.
   - Notes, public reply, tags and "handled" are review.manage. "Handled" approves the follow-up task.
   - **Publishing is review.publish (Owner).** Only DIRECT reviews with consent can be published. Unpublishing sets WITHDRAWN. The website query also filters `PUBLISHED` and `DIRECT` explicitly, on top of anon RLS, and is refreshed by tag.
   - A public reply on a platform review is our record of what was posted there.
8. **Analytics** (review.read):
   - Monthly average in IST months, overall and by source; category averages; per-home averages.
   - NPS = % promoters (9–10) − % detractors (0–6), from our own form.
   - "Guests who reviewed": DIRECT reviews ÷ review links issued in the period. "Replied to": reviews with a reply ÷ all reviews. Low scores handled.
   - Top issue tags; average rating by staff on duty (a review counts for each person on duty).
9. **Settings** (Owner, property.manage): delay, thresholds, the three platform links, and who sees the platform buttons.

## Overrides and decisions flagged (per PLAN §0)

- **Review gating: the brief vs PLAN Q26.** The brief says score ≥ 4 gets the Google / Airbnb buttons. PLAN Q26 (confirmed) says every departed guest gets the same link and any Google/OTA prompt goes to all guests or none. Google's policy prohibits selectively soliciting positive reviews ("review gating"), and Airbnb's and Booking.com's terms are similar.
  - Built as a setting, `reviewExternalPrompt`, **defaulting to "everyone" (Q26)**. "Only high scores" gives the brief's behaviour, with a policy warning beside it.
  - The low-score private alert and task happen in both modes, so nothing of the brief's service-recovery intent is lost.
  - **The Owner should confirm which mode to use.**
- **Consent defaults to unticked** (the earlier portal form had it ticked), so publication is an explicit choice.
- **Platform reviews are never shown on our website.** That's their content under their terms, and the guest didn't consent to us.
- **Low-score task due in 4 hours**, assigned to the Manager role. The brief says "create a follow-up task" without a due time.

## Consequences

- Migration `20261127090000_reviews`: the Review columns, `ReviewNote`, `ReviewStaff`, GuestInfo review settings, range checks, and a backfill of `reviewedAt` and `unitId`. RLS is regenerated; the CRM migration is frozen.
- New env: `REVIEW_LINK_SECRET`.
- Tests: `tests/integration/reviews.test.ts` (10 cases):
  - the day-after message carries a working signed link; tampered and invalid tokens fail; not before check-out; one per stay;
  - high and low scores; photos guarded; both prompt modes; settings Owner-only;
  - manual and CSV import with dedupe and bad rows;
  - panel actions and publish rules; analytics numbers; staff on duty.
- Not done:
  - Pulling reviews automatically from the Google Business Profile, Airbnb or Booking.com APIs (Google's needs a verified, approved API project; the OTAs don't offer one at this size). CSV import covers it.
  - Posting replies to those platforms from here.
  - Guest photos are not shown on the website yet; they stay private, for the team.
  - Sentiment or automatic tagging of comments. Tags are by hand, with suggestions.
