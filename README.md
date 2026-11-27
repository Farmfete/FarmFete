# FarmFete Stay CRM

Bookings, guests, staff work and cash-basis books for FarmFete, built to become a multi-property SaaS.
Plan: [`PLAN.md`](PLAN.md) · Decisions: [`docs/adr/`](docs/adr) · Conventions: [`CLAUDE.md`](CLAUDE.md)

**Stack:** Next.js 16 (App Router, Cache Components) · TypeScript · Tailwind v4 + shadcn/ui · Prisma 7 · Supabase (Postgres + Auth) · Vitest

## Run it locally

Prerequisites: **Node 22+**, **Docker** (Supabase runs its local stack in containers).

```bash
npm install                       # also runs `prisma generate`
npm run supabase:start            # first run pulls images; prints API URL + keys
cp .env.example .env              # then fill it in (below)
npm run db:migrate                # applies prisma/migrations (tables, RLS, constraints)
npm run db:seed                   # demo data; needs SEED_STAFF_PASSWORD in .env
npm run dev                       # http://localhost:3000
```

`.env` for local Supabase (values from `npm run supabase:start`, or `npx supabase status`):

```dotenv
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
DIRECT_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/ff_test
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<publishable / anon key>
SUPABASE_SERVICE_ROLE_KEY=<secret / service_role key>
NEXT_PUBLIC_SITE_URL=http://localhost:3000
SEED_STAFF_PASSWORD=<choose one, 10+ chars, letters and digits>
CRON_SECRET=<openssl rand -base64 32>
```

Rebuild from scratch any time with `npm run db:reset` (drops, migrates, seeds).

> **Upgrading an existing dev database to the units migration:** `20261119090000_units_availability` restructures units and refuses to run on a database that already has units or bookings. Run `npm run db:reset`; there is no production data yet.

Background jobs (hold expiry every minute, channel calendar sync every 15 minutes):

```bash
npm run worker        # local: runs both jobs on a timer, alongside `npm run dev`
```

On Vercel, `vercel.json` schedules `GET /api/cron/release-holds` and `/api/cron/calendar-sync`, authenticated with `CRON_SECRET`.

## Seed logins

| Who | Sign in at | Credentials | Lands on |
|---|---|---|---|
| Owner / Admin | `/login` | `owner@farmfete.test` + `SEED_STAFF_PASSWORD` | `/admin` (sidebar: overview, calendar, bookings, units, add-ons, property, staff, books, audit) |
| Manager | `/login` | `manager@farmfete.test` + `SEED_STAFF_PASSWORD` | `/manager/bookings` (back office; "Phone view" for the staff tabs) |
| Caretaker | `/login` | `caretaker@farmfete.test` + `SEED_STAFF_PASSWORD` | `/staff/caretaker` (Guests · Tasks · Cash · Help · Me, Hindi by default) |
| Kitchen | `/login` | `kitchen@farmfete.test` + `SEED_STAFF_PASSWORD` | `/staff/kitchen` (Meals · Prep · Buy · Help · Me, Hindi by default) |
| Guest (phone) | `/guest/login` | `98000 00000` → code **123456** (test OTP in `supabase/config.toml`, no SMS sent) | `/guest` (Aarav Shah's bookings) |
| Guest (email) | `/guest/login` | any seeded guest email, e.g. `aarav.shah0@example.com` → code arrives in Mailpit at http://127.0.0.1:54324 | `/guest` |

Staff accounts are invite-only (sign-ups are disabled). To try the invite flow, sign in as the Owner → **Staff** → invite; the email lands in Mailpit.

## Seed data (placeholders)

One organisation, legal entity and property. Units: **Entire Farm** (whole property) containing Papa's Villa, The Vanity and The Nest (cottages), with amenities. Pricing (all **placeholders** until the rate card): Direct / OTA (+18%) / Corporate (+5%) plans; per-unit base, weekend, extra-guest, floor and ceiling rates; the dynamic rules above; Indian holidays 2026–2027 with placeholder uplifts; an example "no Saturday check-ins" rule (off); promo codes `WELCOME10` and `MONSOON2000`; GST slabs in a DRAFT tax profile. Five add-ons (one inactive), approved house rules, a *proposed* cancellation policy (D4 tiers, awaiting approval), and two maintenance blocks in the coming weeks. Then 4 staff, 25 clients, 40 bookings across the past 6 and next 2 months (meals, folios, verified receipts, cash-basis journals), 30 enquiries and 15 reviews.
**All rates, capacities and the 5% tax are placeholders** until Shivam's rate card and the CA's tax sign-off arrive (PLAN.md §7).

## Tests

```bash
npm run verify        # schema/RLS/route-audit freshness + typecheck + lint + unit + integration
npm run test:e2e      # the whole stay in Chrome against a production build (Playwright; fake Razorpay, local sign-in)
npm run test:load     # five years of synthetic history, timed screens → docs/PERFORMANCE.md
tools/lighthouse.sh   # mobile Lighthouse on every public page → docs/LIGHTHOUSE.md (needs `next start -p 3190`)
```

Integration tests **create and drop** the database named in `TEST_DATABASE_URL` (the name must contain "test"). They apply the real migrations and the real seed, then check:
- **Kitchen cannot read amounts:** the guard refuses money operations, and Postgres has no SELECT on any `*Paise` column for the kitchen role.
- **Caretaker cannot read P&L:** guard refusal, the P&L view and journals denied, only their own cash account visible.
- **A guest cannot read another guest's booking:** not found via the guard, invisible via RLS even to an unfiltered query.
- **Website** (`website.test.ts`): the anonymous role sees only published content and approved policies, never private photos or unpublished reviews; enquiries store channel, dates and first/last-touch UTM; bookings keep attribution; night strip, search, booking quote and checkout all charge the same; content validation (SEO lengths, WhatsApp, GA4, Pixel, links, exit-offer promo), photo dimensions and tags, reordering; only the owner edits content.
- **Pricing** (`tests/unit/pricing-engine.test.ts`, 67 cases; `pricing.test.ts`): every layer alone and stacked in order, rounding, floor/ceiling, extra guests by age band, meals, promo rules, repeat-guest hook, manual changes and caps, stay rules and overrides, GST slabs per night, totals that add up, reproducible snapshots, holiday dates; against the database: occupancy from real holds, holds keep their price after rate/season/override edits, frozen quotes, reasons required, Direct stays cheapest, promo limits, and who may see or change prices.
- **Availability** (`availability.test.ts`): overlaps rejected; whole-property vs cottage conflicts in both directions with nothing left half-claimed; **two simultaneous online checkouts for the same dates: exactly one succeeds**; expired holds free up (inline and via the sweeper); manual holds capped at 24 h, checkout holds 15 min; search by guests and type; calendar states; iCal import as blocked with source, cancellation and conflicts; export without guest data; caretaker and kitchen can't hold or block; the manager can't edit property settings or unit details (also refused by the database).
- The double-booking exclusion constraint (including Entire Farm vs a single unit, the 2h turnover buffer, and 50 concurrent attempts), the booking state machine and confirmation gate, ledger balance and immutability, booking-code concurrency, tenant isolation, the audit log, the invite flow, and guest auto-creation.

## Property, units and availability

| Screen | Who | What |
|---|---|---|
| `/admin/property` | Owner | Name and address, map pin (Google Maps link or coordinates, with a map preview), check-in/out times and turnover buffer, house rules (versioned), cancellation policy (draft → approve), GST (GSTIN format and checksum checked), bank and UPI for invoices (account number never shown in full) |
| `/admin/units` | Owner | Units with type (whole property / cottage / room / lawn), max guests, base occupancy, bedrooms, beds, amenities, photos, active flag; per-unit iCal export link and channel calendar imports |
| `/admin/addons` | Owner | Add-ons: per booking / per person / per night, price, needs kitchen, needs caretaker prep, active, sold online |
| `/admin/calendar`, `/staff/calendar` | Owner, Manager, Caretaker (view) | Month and week views, units × nights, coloured free / held / confirmed / blocked. Tap a booking or block to open it, or a free night to hold or block it |
| `…/bookings/new` | Owner, Manager | Manual hold (up to 24 h) or a maintenance / owner block with a reason |

**One availability engine** (`src/server/availability/engine.ts`) is used by every screen, the public checkout API and the iCal sync:
- `isAvailable(units, dates)` and `searchAvailability(dates, guests, type)`.
- **Whole property vs cottages:** inventory is claimed only on leaf units. Booking "Entire Farm" claims all three cottages, so the per-unit exclusion constraint makes each side block the other, inside Postgres.
- **Holds:** online checkout holds last 15 minutes and manual holds up to 24 hours (property settings). An expired hold counts as free immediately, is released inline when someone claims the dates, and is swept every minute (booking → `HOLD_EXPIRED`).
- **iCal:** `GET /api/ical/<token>.ics` per unit (busy nights only, no guest data). Channel feeds are pulled every 15 minutes; their bookings show as **blocked** with the channel name. A channel booking that clashes with ours is kept as `CONFLICT` for a person to resolve, not dropped.
- Only the engine writes inventory claims; a test enforces this.

## Dynamic pricing

`quotePrice(input, config)` in `src/lib/pricing/engine.ts` is a pure function (no database, no clock). It returns the total, a line-by-line breakdown, GST by rate, and every rule applied. Each night's room rate goes through these layers in order:

| # | Layer | Where to edit |
|---|---|---|
| 1 | Base rate per unit per booking type (stay / day event) | `/admin/pricing/rates` |
| 2 | Friday / Saturday / Sunday rates | `/admin/pricing/rates` |
| 3 | Seasons & special dates (% / ₹ ± / fixed); one per night, highest priority then shortest. Indian holidays 2026–2027 pre-loaded. Or the owner's dated rate (bulk edit), which replaces 1–3 | `/admin/pricing/seasons`, `/admin/pricing` |
| · | Channel plan: Direct (cheapest, enforced) / OTA / Corporate | `/admin/pricing/rates` |
| 4 | Occupancy: ≥ 45% of cottages booked that night → +10% | `/admin/pricing/rates` |
| 5 | Lead time: last-minute (< 3 days), early-bird (> 60 days) | `/admin/pricing/rates` |
| 6 | Length of stay: 2+ / 4+ nights (highest tier only) | `/admin/pricing/rates` |
| 10 | Floor and ceiling per unit | `/admin/pricing/rates` |
| 8 | Promo codes (% or flat; validity, stay dates, usage limit, min nights, channel), room nights only, never below the floor | `/admin/pricing/promos` |
| 9 | Repeat-guest discount: hook only, off until the CRM decides who's returning | `/admin/pricing/rates` |
| 7 | Extra adult / child / pet above base occupancy (flat per night) | `/admin/pricing/rates` |

Then come meals (per person per night, by age band), add-ons, an optional manual adjustment (reason required; managers capped at 10% by default), and GST. GST uses the value-per-unit-per-day slab (≤ ₹7,500 → 5%, above → 18%), and meals follow the room. It's marked **provisional** until the CA approves the tax profile (PLAN.md Q5).

**Minimum stay / closed to arrival or departure** come from seasons (e.g. 2-night minimum on long weekends) and stay rules (e.g. no Saturday check-ins). The website refuses those stays. Staff can still hold them with a reason.

**Prices are locked when dates are held.** Every manual or online hold stores an accepted quote: the input plus the full config snapshot and the lines. The database refuses any later change to an accepted quote's prices or lines, so rate and rule edits never reach a held or confirmed booking. The booking page shows that locked price.

Screens: `/admin/pricing` (heat-map of tonight's rate per unit, bulk edit a date range with a reason), `/admin/pricing/quote` and `/staff/quote` ("what would a guest pay?" for any dates; the Manager can view and quote). Only the Owner can edit.

## Public website

Pages: `/` (hero, night strip, homes, highlights, experiences, reviews, Instagram strip, FAQ teaser, location) · `/stay` and `/stay/<home>` · `/experiences` · `/events` (enquiry form) · `/gallery` (filter by place and season) · `/reviews` · `/location` · `/house-rules` · `/cancellation-policy` · `/faqs` · `/contact` · `/book` (checkout; a booking request when Razorpay isn't configured).

- **Content:** everything is edited in **Admin > Website** (`/admin/content`): page text and SEO titles/descriptions, photos (upload, place/season tags, reorder, choose the hero), highlights, experiences (priced from add-ons), event types, the Instagram strip, FAQs, WhatsApp, Instagram, GA4, Meta Pixel, distance from the nearest city, and the optional exit offer. A checklist shows what's still missing before launch. Homes and their photos stay in Units, prices in Pricing, address/map/times/policies in Property.
- **Live availability and prices:** the night strip shows the next 30 nights (homes free, lowest price) and prices any stay from the pricing engine, so the website, the booking request and checkout always agree. "From ₹X / night" on each home is the lowest 1-night Direct rate over the next 90 nights.
- **Rendering:** content pages are static and refreshed instantly when content changes (cache tags), at the latest hourly; anything showing today's prices or availability is a prerendered shell with only those parts streamed per request.
- **Enquiries and attribution:** every enquiry goes into the enquiry table (the Query Directory, Prompt 9) as channel WEBSITE with first- and last-touch campaign data (`utm_*`, gclid, fbclid, referrer, landing page) captured by `src/proxy.ts`. Online bookings store the same on `Booking.attribution`.
- **Analytics:** GA4 and Meta Pixel load only after the visitor allows them. Events: `view_item` (a home's page), `begin_checkout` (a home chosen at checkout), `add_payment_info` (pay step), `generate_lead` (any enquiry), `purchase` (once per booking, when it is confirmed by payment).
- **SEO:** per-page titles and descriptions, canonical URLs, `sitemap.xml`, `robots.txt`, Open Graph images, schema.org `LodgingBusiness` with `AggregateRating` and published reviews, `FAQPage` on /faqs.
- **Until you upload photos,** every image slot shows an illustrated landscape (clearly an illustration, never passed off as the property).
- **Lighthouse (mobile, production build):** performance 95–100, accessibility, best practices and SEO 100 on the pages tested.

## Guest booking, payments and the guest portal

**Checkout (`/book`, 4 steps, mobile-first):** dates, guests, children's ages and pets → the homes free for them, each priced by the pricing engine with stay rules (minimum nights, closed to arrival) enforced; meal plan, add-ons and promo code with a live total; guest details with **phone OTP** (Supabase SMS; verifying also signs the guest in to the portal), email, occasion, ETA, requests, optional GST billing (GSTIN validated) and acceptance of the house rules and cancellation policy (time and policy versions stored on the booking); then **pay the advance (default 30%) or in full** through Razorpay. "Day event or party" goes to the events enquiry.

**Holds:** starting payment places a 15-minute hold (Property setting) and freezes the price. It is released at once if the guest closes the payment window or Razorpay reports `payment.failed`, and by the sweeper when time runs out. A payment that still lands later confirms the booking if the dates are free; if someone else took them it becomes **PAYMENT_CONFLICT** for a manager (money recorded, no automatic refund).

**Money is only counted when Razorpay says so.** `POST /api/webhooks/razorpay` checks `X-Razorpay-Signature` (HMAC-SHA256 of the raw body) before anything is parsed or stored, and processes each `x-razorpay-event-id` once, in the same transaction as its effects; receipts are also unique per payment id. The browser callback only triggers a server-side check with Razorpay, and a reconcile job (every 5 min) recovers lost webhooks. A captured payment creates a VERIFIED receipt, its allocation to the stay folio and a balanced journal entry (Dr 1030 Gateway clearing; Cr 4010 / 4030 / 4040 by what was sold; Cr 2015 GST suspense), then confirms the booking once the up-front amount is covered, plans the kitchen's meals and queues the guest and staff notifications.

**Balance:** a Razorpay payment link goes out 7 days before check-in, reminders at 3 and 1 days (Property settings), never once paid. The caretaker's Today board shows "Collect ₹…" for anyone arriving with money owed.

**Admin:** each booking page has a Payments panel (paid / refunded / due, every attempt, receipts, refunds with Razorpay status, "send payment link", refund to the original payment, cancel with the policy refund pre-filled). **Guest requests** (`/admin/requests`, and in Approvals for managers) shows each change re-priced now, with approve / decline.

**Guest portal (`/guest`):** bookings with status, itinerary, meals by day, price breakdown, paid and due, **pay balance**; the **arrival form** (opens 5 days before: guests and ages, food per guest and per meal, allergies, ID uploads to private storage, vehicles, ETA, special arrangements; every save re-plans the kitchen board and alerts staff); **request a change** (priced by the engine first, approved by a manager; more → balance, less → refund); **cancel** with the refund shown first (while the cancellation policy is only proposed, DEC-04, this becomes a request; under an approved policy it cancels at once and the refund waits for a manager to send); **bill / GST tax invoice and receipts as PDF**; review after check-out; book the same home again.

**Razorpay test mode, for real:** put test keys in `.env.local`, expose your dev server (e.g. `ngrok http 3000`), add a webhook for `https://<tunnel>/api/webhooks/razorpay` with the events listed in `.env.example`, then book on `/book` and pay with Razorpay's test UPI/card details. The automated test (`tests/integration/guest-booking.test.ts`) runs the same flow against a local stand-in that speaks Razorpay's API and signs webhooks the same way.

## Notifications

One event bus: code calls `emit()` inside the transaction that made the change (outbox), so a message exists only if the change committed. Jobs turn events into messages, send them and log every send (Admin → Messages → Send log: channel, template and version, recipient, status, times, errors, fallbacks).

**Guests** get email (Resend, React Email layout) and WhatsApp (Meta WhatsApp Cloud API, approved templates only) for: enquiry received (with live availability for their dates), booking confirmed (bill PDF attached), every payment (receipt PDF), T−7 (balance link + arrival form), T−3 (only if the balance or form is pending), T−1 (map pin, caretaker, check-in time, what to carry, house rules), check-in day (Wi-Fi, emergency contacts), the day after check-out (review + rebook offer), approved changes, cancellations and refunds. Birthday, anniversary and win-back messages are off until switched on, carry an unsubscribe link, and skip anyone who opted out (link, or replying STOP on WhatsApp).

**WhatsApp:** messages go only on templates Meta has approved — submit each WhatsApp text in Meta Business Manager under the name shown in the editor, then **Sync WhatsApp approvals**. If WhatsApp can't send, the guest gets the email (or an SMS through Twilio when there's no email); staff "what changed" alerts fall back to SMS.

**Staff:** new bookings → manager and caretaker (kitchen when meals are included). Any change to dates, guest count, ETA, meals, diets, add-ons or amount due → each affected role gets "what changed" with old → new and must tap **Acknowledge** (in the app's bell / Alerts page; also WhatsApp and phone push). Not acknowledged in 1 hour (setting) → the manager is alerted (the owner, if it was the manager's). Kitchen copies never contain amounts. Daily digest at 8 am per role: today's and tomorrow's arrivals, departures, meals and collections.

**Admin → Messages:** every template with on/off per channel, version history, the editor (variables like `{{guest_name}}`, `{{checkin_date}}`, conditional sections `{{#due}}…{{/due}}`), live preview with a real booking, and test send. **Settings:** Wi-Fi, caretaker, emergency contacts, what to carry, directions, brochure, returning-guest code, sending address, escalation time, digest hour, marketing switch, and which channels are connected.

Jobs: `notify-dispatch` and `notify-send` every minute, `notify-escalate` every 5 minutes, `notify-digest` and `guest-journey` hourly (Vercel: daily at 08:05 and 09:30 IST), `marketing` daily. Webhooks: `/api/webhooks/whatsapp` (statuses, STOP; verify token + app-secret signature) and `/api/webhooks/resend` (delivered/opened/bounced; Svix signature).

## Bookings back-office (`/manager`)

For the manager, and the Owner (Admin → **Back office**). Managers land here after sign-in; "Phone view" goes back to the mobile tabs they use on the floor.

**New booking** (phone, walk-in, WhatsApp, OTA, corporate, referral, agent): the same fields and the same pricing engine as the website, with a live price. OTA bookings record the OTA and its reservation number and are priced on the OTA channel; corporate on the corporate channel. Discounts need a reason and are capped for managers by the property's limit. Stay rules can be overridden only with a reason. Four ways to take payment:
- **Money received now** (cash / UPI / bank / card / cheque): the dates are held and the payment waits in **Payments to verify**; the booking confirms when someone *other than whoever entered it* verifies it.
- **Payment link**: a Razorpay link for the advance or the full amount (copy, or send on WhatsApp); paying confirms the booking through the webhook.
- **On account** (OTA or corporate only): confirmed at once; the OTA payout or company payment is recorded later.
- **Hold the dates** for up to 24 hours.

**Bookings list**: filter by dates, status, home, source, channel, money due and pre-arrival form pending; search by phone, name or booking ID.

**Booking page**: guest and stay, guest list and meals, charges (stay lines from the engine; extras and damages with GST 0/5/12/18%, void with a reason), payments (advance, part, balance, refunds, deposit and deposit refunds; method and account; verify / reject), the **refundable security deposit** (kept apart from the bill), balance, staff tasks, guest requests, PDFs (bill / tax invoice, receipts), internal notes, a timeline from the status history and audit log, and every message sent. Actions: **confirm, check in, check out, close, cancel** (policy refund proposed, overridable with a reason), **no-show** (from the check-in day; dates released), and **change** dates / home / guests / meal plan / add-ons: re-priced now, the difference shown before saving, and each affected role gets a "what changed" alert to acknowledge.

**Task board**: room prep (2 h before check-in), add-on set-ups (bonfire, decor, cake…), and the deep clean after check-out are created per booking when it confirms, assigned to a role with a due time, and follow the booking when its dates or home change (cancelled tasks drop off).

**Money rules (tested in `tests/integration/backoffice.test.ts`)**:
- `due = total − net payments`, always. Total = stay + extras charges; net payments = verified payments allocated to the bill minus completed refunds of them.
- The security deposit is never revenue: received → Dr cash/bank, Cr **2030 Security Deposits Held**; returned → Dr 2030; only the part used for damages becomes income (Dr 2030, Cr revenue + GST).
- A cancelled or no-show stay is re-billed as one "amount retained" line equal to what is kept after refunds, so it owes nothing once refunds are done.

## Staff phone panels (caretaker, kitchen, SOPs)

Built for a cheap Android phone: big buttons (56 px+), steppers and choice buttons instead of typing, the camera opens straight from photo buttons, server-rendered pages with little JavaScript. **हिंदी / English** toggle in the header (remembered on the phone; caretaker and kitchen start in Hindi).

**Caretaker (`/staff/caretaker`)**: who should have arrived, arriving today, leaving today, in the house, tomorrow, next 7 days. Each guest card: name, how they booked, homes and meal plan, adults / children (ages) / pets, arrival time, vehicles, occasion, requests, add-ons to set up, arrival-form and ID status, **amount to collect (balance + security deposit)** with what is already waiting for verification, Call and WhatsApp buttons.
- **Check-in**: tick the IDs seen against the arrival-form list; photograph a missing ID (private, deleted 120 days after check-out), including for someone not on the list; count the actual party with steppers: more people → the extra-guest charge is priced by the pricing engine (today's rates, same home and dates) and added to the bill, the kitchen's plan is updated, and the manager is alerted; fewer → recorded, kitchen updated, manager decides any refund; collect the balance and the deposit in cash or UPI (UTR required), which waits for a second person to verify; mark checked in (allowed with money still due, and the manager is told).
- **Check-out**: inspection checklist (OK / problem per item, note); damages with photos and a cost (charged without GST, manager alerted to check it); deposit: take unpaid charges from it and give the rest back in cash from the caretaker's own cash, or leave it for the manager to send by bank; mark checked out (needs the inspection; the manager is told if money is still open).
- **Extras on the spot**: add-ons at the list price (priced by the engine, on the bill; kitchen told if needed), and extra plates for a meal (kitchen gets old → new to acknowledge; manager told to charge).
- **Tasks** (Start / Done), **incident log** with photos (damage, no power / water, medical, noise or rules, safety, complaint, lost & found; medical and safety go to the manager *and* owner at once), **Tell the manager**, and the **closing cash count** (note-by-note counter, blind: the app compares with the books after saving; any difference alerts the manager and owner; saved per day for the accounts module).

**Kitchen (`/staff/kitchen`)**: changes to acknowledge (old → new, **Acknowledge** button) on top; a 7-day strip; for the chosen day, each meal (breakfast, lunch, hi-tea, BBQ, dinner) with serving time, and per booking the homes, lead guest's name, adults / children, veg / non-veg / Jain (and vegan, egg, not told), allergies in red, and the menu package. **Prep** (`/staff/kitchen/prep`): totals across bookings per meal, packages, allergies and a per-booking table, printable on one page. **Buy** (`/staff/kitchen/purchases`): shop, what, bill amount, paid by (own money / shop credit / business UPI), bill photo (or a reason), sent to the manager for approval (it reaches the books once approved; a double tap saves once). Kitchen screens never show amounts or guest phone/email (the kitchen's database role can't read them either).

**SOPs ("What to do if…")**: 11 starting procedures in English and Hindi (guest early, late or not arrived, more or fewer guests, balance not paid, extras on the spot, early check-out, damage, noise or house rules, power or water, medical emergency, same-day cancellation or no-show). Each has steps, who to call (manager and owner numbers from the staff list, the guest's number when opened from their booking, fixed numbers like 108), and buttons that open the right screen. They appear next to the screen they're about (arrivals, check-in, check-out, incidents, kitchen) and in the Help tab, filtered by role. **The Owner edits them in Admin → SOPs**; the starting text is generic and should be adapted.

**Offline**: while online, each phone saves today's (and tomorrow's) work for its user every 10 minutes: guests and amounts to collect (caretaker), prep sheets and alerts (kitchen), tasks and all SOPs. With no signal, staff pages fall back to `/staff/offline`, a read-only view of that copy. Nothing can be changed offline, and the copy is wiped on sign-out.

## CRM: Query Directory and clients (`/manager/queries`, `/manager/clients`)

**Queries come in by themselves:** website enquiry form; WhatsApp: a tap on any WhatsApp button on the site opens an anonymous query that the first message from that number (within two hours) fills in, and a message from a new number starts a query on its own; website checkouts that lapse without payment (job every 5 minutes, with a follow-up task due in an hour and a manager alert); campaign attribution (UTM, gclid, referrer, landing page) is kept on each. **Quick add** for calls and DMs: type the phone, tap how they came in, done; dates (or "flexible"), guests, type, budget, occasion, notes and assignee are optional.

**Pipeline**: New → Contacted → Quoted → Negotiating → Converted / Lost, as a board (move with the stage picker) or a list with filters. Lost needs a reason. Converted happens when the query's booking confirms (or when the guest books those dates online). First-response time is measured for every query (median over 30 days on the page; "waiting" shown on unanswered ones). **Follow-ups**: one tap for in 1 hour / 3 hours / tomorrow 10 am / 3 days; each is also a task on the manager's board, reminds once when due, and shows in **Due today**.

**From a query**: check availability for its dates (or others) with prices from the pricing engine, then send a quote by WhatsApp and/or email, either a price only (valid 1–7 days) or with the dates held for 24 h and a Razorpay **pay-now** link (advance or full); paying confirms the booking and converts the query. Every quote is stored on the query. **Convert to booking** opens the new-booking form with everything filled in.

**Clients**: one profile per phone, with city, company, GSTIN, birthday and anniversary, tags (VIP, corporate, family, party, blacklist with a required reason), notes, ID documents on file, marketing opt-in per channel, and their bookings, queries and reviews. Computed, never stored: stays, nights, lifetime revenue (payments received, net of refunds, deposits excluded), average spend per stay, last and next stay, cancellations and no-shows, money due, preferred home, usual occasion and average review score. A **repeat-guest badge** shows on the bookings list and booking page, queries, clients and the caretaker's guest cards. **Rebook** opens a new booking with the same home, party, meal plan and add-ons.

**Repeat-guest discount**: 5% from the guest's 2nd stay, 10% from the 4th (Admin → Pricing → Rules, editable tiers), recognised by phone, in every price: website checkout (after the phone is verified), new bookings, quotes and changes.

**Lists**: win-back (no stay in 6 months, adjustable), birthdays and anniversaries in the next 30 days, top guests, blacklist. **Duplicates** (same email, same phone, or same name and city) and **merge**: Owner only, audit-logged. **Export CSV**: Owner only, every export logged.

## Reviews (`/review/<link>`, `/manager/reviews`)

**Asking.** The day after check-out (Owner can set 0–14 days in Reviews → Settings) every departed guest gets the thank-you message with a **one-tap review link**: no login, signed for that booking (HMAC with `REVIEW_LINK_SECRET`; only a hash is stored), valid 60 days, spent after one review. The guest portal's "Review your stay" opens the same link.

**The form** (works on a phone): overall stars; optional cleanliness, food, staff, location, value and amenities stars; "would you recommend us" 0–10; comment; up to 6 photos; name to show; consent to show it on the website (off until ticked).

**After sending.** The thank-you page offers **Review us on Google** (and Airbnb / Booking.com for guests who booked there), using the links in Settings. A score at or below the low mark (3★) alerts the **Owner and Manager at once** (phone push, WhatsApp/email per their alert settings) with the weak categories, NPS, comment and phone, and opens a high-priority follow-up task for the manager, due in 4 hours. Other reviews notify the manager.

**One place for every review.** Google, Airbnb, Booking.com, MakeMyTrip or other reviews can be typed in (with an optional booking code that links the guest and the staff on duty) or **imported from CSV**: columns are matched by name, Booking.com's 10-point scores become 5-point stars, and the same review is never imported twice.

**The panel**: filters by source, score, home, month, issue tag, status (not replied, low score open, can be shown, on the website) and words. Each review shows its booking, client and **staff on duty** (who checked the guest in or out, did the stay's tasks, or signed in for shifts during it). Managers add team notes, a public reply, issue tags (AC, food delay, …) and mark the issue handled (closes its task). **Showing a review on the website is the Owner's call**, and only for our own guests' reviews with their consent; platform reviews stay on their platform.

**Analytics**: average rating by month (and by source), by category, by home, NPS, guests who reviewed out of those asked, reviews replied to, low scores handled, most-mentioned issue tags, and average rating by staff on duty; 6 / 12 / 24 months, any source.

## Accounts (`/manager/accounts`)

**Who**: the Owner has everything. The Manager enters and approves expenses, closes the day's cash, and reads balances and statements of money accounts (cash, banks, Razorpay, OTA receivables, guest advances, deposits, GST, payables); never income or expense accounts, the P&L, transfers or reconciliation.

**Chart of accounts** (seeded, editable in Accounts → Chart of accounts): cash at property and with the owner, HDFC and SBI, Razorpay settlement, OTA receivables; guest advances, security deposits held, GST payable, staff payables (and suppliers payable); the income heads, direct costs and operating expenses from the brief; owner's capital, drawings, fixed assets and depreciation. Accounts the posting rules use keep their kind; rename, renumber and add your own freely.

**Posting rules (accrual)**:
- Money paid before or during a stay goes to **Guest advances**.
- At **check-out**, the bill becomes revenue, split by income head and home from its lines, with GST to **GST payable**. Cancellations and no-shows recognise only the amount retained.
- A bill that changes after check-out (late damage, refund after cancelling) corrects itself; an hourly job is the safety net.
- **Deposits** sit in Security deposits held; applying them to damage or refunding them moves only that liability.
- **Razorpay** receipts are gross; the settlement report posts each payout: net to the bank, fees as an expense (per booking), the payments off the Razorpay balance.
- **OTA stays** recognise gross revenue, OTA commission (default % per OTA, editable) and what the OTA owes in OTA receivables. Record the payout as a transfer.
- **Entries never change**: corrections are reversals (Owner), dated on an open day. Each **daily cash closing** (expected vs counted, difference posted as short / over) locks the books through that day, enforced in the database; the Owner can reopen with a reason.

**Screens**: balances; account statement with running balance (reverse from it); expenses with bill photo (kitchen and caretaker spends are approved here and reach the books then); transfers (cash to bank, paying staff back, OTA payouts, GST paid, owner's capital); daily cash closing; bank statement upload (HDFC / SBI / most CSVs) with auto-match by amount, date and UTR and manual match; Razorpay settlement upload; chart of accounts with OTA commission rates and manual entries (opening balances, depreciation).

**Reports** (Owner): P&L for a month, quarter (Apr–Jun = Q1), financial year (Apr–Mar) or custom dates, against the previous period and the same period last year, with % of revenue, gross margin, EBITDA and margin, depreciation optional, net profit; cash flow; GST summary (output tax by month and rate); profitability by home (with shared costs spread by revenue) and by booking type; trial balance. Every report exports to **Excel** and **PDF**.

## Owner dashboard and reports (`/admin`, `/admin/reports`)

**Dashboard**: this month against last month and the same month last year.
- **Funnel**: website visitors → queries → quotes sent → bookings confirmed, conversion at each step, by source.
- **Bookings**: confirmed, nights sold, occupancy, ADR, RevPAR, average lead time, cancellations.
- **Money**: revenue and profit from the P&L, collections, dues outstanding, refunds pending, deposits held, cash and bank balances.
- **Reviews**: average and NPS, the latest five, low scores still to follow up.
- **Today**: arrivals and departures, unacknowledged staff alerts, pre-arrival forms waiting, items to reconcile.
- **Next 30 days**: homes taken each night and revenue on the books.

**Reports**, for a month, quarter, financial year or custom dates, compared with the period before and last year. Every report has charts and tables and exports to Excel or PDF:
1. Queries and conversion: by source, month and who handled them; lost reasons.
2. Occupancy, ADR and RevPAR: by home, weekday vs weekend, season.
3. Revenue: by stream, direct vs OTA, booking type.
4. P&L and cash flow.
5. Dues ageing, refunds, and discounts and price overrides by who made the booking.
6. Clients: new vs repeat, top guests, how many came back.
7. Reviews: trend, category scores, issue tags.
8. Pricing effectiveness: what nights sold for against the rate card; promo codes.
9. Staff: alerts acknowledged on time, tasks completed, cash differences.

**Monthly owner report**: on the 2nd of each month, last month's report is emailed to every Owner as a PDF, once (job `owner-report`, hourly; needs `RESEND_API_KEY`). The same PDF for any month is at `/admin/reports/monthly?month=YYYY-MM`.

**Where the numbers come from**: money comes from the ledger (accrual: revenue at check-out). Nights, occupancy, ADR and RevPAR come from bookings and their bill lines for each night, over the physical homes (an Entire Farm stay counts in each home). Website visitors are counted by the site itself: one anonymous cookie per browser per day, with its source, and nothing personal. `tests/integration/insights.test.ts` recomputes every figure from the tables in plain SQL.

## Production (`DEPLOY.md`)

Vercel (Mumbai) + Supabase (Mumbai), separate staging and production; the full runbook, DNS for email (SPF, DKIM, DMARC), Razorpay live setup, crons, monitoring and the go-live checklist are in **[DEPLOY.md](DEPLOY.md)**. Decisions and the remaining risks: **docs/adr/0013-production.md**.

- **Go-live setup**: `npm run setup:production` (property, homes, roles, chart, settings, website copy; the Owner invited by email; no demo data). Never run `db:seed` on a real database.
- **Import your data**: Admin → **Import data**. Clients, queries, bookings and opening balances from Excel or CSV; every file is a dry run first, with problems listed by line; the Owner approves the import.
- **Security**: docs/SECURITY.md (layers, plus a generated audit of every route and its guard). Deployments refuse to boot with test keys in production, live keys on staging, or any test switch.
- **Privacy (DPDP)**: consent recorded with the notice version; Privacy, Terms and Refund pages; guests download their data or ask for erasure (`/guest/privacy`); the Owner carries it out (`/admin/privacy`); ID photos deleted 90 days after check-out.
- **Backups and restore**: docs/RESTORE.md (nightly encrypted dump with a weekly restore drill; the Owner's weekly Excel workbook).
- **Health**: `/api/health` (database ping) for the uptime monitor; errors to Sentry with personal data removed.

## How access control works

One catalogue (`src/lib/access/catalogue.ts`) drives both layers:
1. **`guard()` / `defineOp()`** check permissions in TypeScript for every page, action and route.
2. **Postgres:** each request runs as a least-privilege role (`ff_owner`, `ff_manager`, `ff_caretaker`, `ff_kitchen`, `ff_guest`, `ff_anon`) with generated GRANTs and RLS policies, so the database refuses what the app refuses.

Details: [`docs/adr/0001-foundation.md`](docs/adr/0001-foundation.md).

## Project layout

```
prisma/schema.dsl.prisma   ← edit this; `npm run db:schema` generates schema.prisma
prisma/sql/<migration>/    ← hand-written SQL per migration (constraints, triggers, functions)
prisma/sql/rls.generated.sql ← generated from the catalogue, appended to the latest migration
prisma/migrations/         ← composed by `npm run db:rls` (never edit migration.sql by hand)
prisma/seed/               ← demo data
src/lib/access/            ← catalogue, guard, defineOp, nav per role
src/lib/format/            ← money (paise), IST dates, phone (E.164), booking codes
src/server/                ← operations (each declares its permission)
src/server/availability/   ← the availability engine, iCal sync, staff ops, public checkout
src/server/property/       ← property settings, units, add-ons
src/lib/pricing/           ← quotePrice engine (pure), holiday calendar, add-on maths
src/server/pricing/        ← config loader, quote storage, owner pricing ops
src/jobs/                  ← hold sweeper + calendar sync (worker / Vercel cron)
src/components/calendar/   ← the units × nights grid shared by admin and staff
src/app/(public)/          ← the public website
src/components/site/       ← site design system: night strip, plates, forms, analytics, JSON-LD
src/lib/content/pages.ts   ← every page's editable text and SEO defaults (site, admin and seed share it)
src/server/site/           ← public content reader (anonymous role), enquiries, Website Content ops
src/app/                   ← (public), login, guest, staff (PWA), admin
tools/                     ← schema + RLS generators, offline migration helper
tests/unit, tests/integration
```
