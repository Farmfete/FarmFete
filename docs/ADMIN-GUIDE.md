# FarmFete admin guide: where to change what

Everything below is changed in the admin; no developer is needed. Changes to the website go live as soon as you press Save.

| You want to change… | Go to |
|---|---|
| Colours, fonts, button colours and corners | Website → **Theme** (pick a preset, adjust, Save; the preview shows it first, and hard-to-read pairs are flagged) |
| Logo, white logo for dark backgrounds, browser/phone icon | Website → **Logo & cover** |
| Cover photo and how dark it is | Website → **Logo & cover** |
| Cover headline and the line under it | Website → **Overview** → Home |
| Text on any button or menu item ("Stay", "Check availability", "Available for your group"…) | Website → **Buttons & menu** (clear a box to go back to the original) |
| Photos, text, galleries or a button band anywhere on the site | Website → **Page sections** → pick the page → Add a section |
| Each home's size label (3BHK), headline, price line, rooms, photos | **Units** → the home → "On the website" and Photos |
| Nightly prices, weekend prices, extra-guest charges, seasons, promos | **Pricing** |
| How many guests a home takes and how many are included | **Units** → the home → Max guests / Base occupancy |
| Experiences and events: card, own page, long description, photos | Website → **Experiences** / **Events** → open an item → "Its own page…" |
| Gallery photos | Website → **Photos** |
| FAQs, WhatsApp number, contact details | Website → **FAQs** / **Settings** |
| Is online payment / SMS / email switched on? | **Property** → Connections |

## Guest pricing now set

- **The Vanity (2BHK):** 4 guests included, up to 6. ₹1,000 per extra guest per night.
- **Papa's Villa (3BHK):** 6 included, up to 12. ₹1,500 per extra guest per night.
- **Entire Farm:** 20 included, up to 20. No extra charge.

Children under 5 don't count towards these numbers.

## Money from staff

- **Approvals** shows everything waiting for a manager: spends with bill photos, cash handed over, counts that didn't match, rooms not ready, and guest payments to verify.
- A spend reaches the books (P&L, the dashboard's expense overview, profit by home) when a manager **approves** it.
- Cash a caretaker hands over moves in the books when the person receiving it presses **I received this amount**.
- **Cash with manager** is the manager's cash box. It's assigned to your first manager automatically; change the holder in Accounts → Chart of accounts.

## Switching on SMS codes (MSG91)

1. On DLT, register your sender ID and an OTP template such as "Your FarmFete code is {#var#}". Link both in MSG91.
2. In Vercel, set `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` and, if the variable isn't called "otp", `MSG91_OTP_VAR`.
3. In Supabase, go to Authentication → Hooks → Send SMS. Choose HTTPS and enter `https://<your-domain>/api/webhooks/supabase-sms`. Copy the secret into `SUPABASE_SMS_HOOK_SECRET`.
4. In Supabase, go to Authentication → SMTP and use Resend, so that email codes come from your domain.
5. Property → Connections shows ✓ for each step.

## Going live with Razorpay

Once Razorpay approves the account (PAN and bank verification):

1. Put the live keys (`rzp_live_…`) in Vercel. Never paste them anywhere else.
2. Add the webhook in Razorpay pointing to `/api/webhooks/razorpay`, and set its secret in Vercel.
3. Redeploy.
4. Property → Connections shows "Live".

## Background jobs and the Vercel plan

On Vercel's free (Hobby) plan, scheduled jobs can run only once a day, so `vercel.json` runs each job once nightly. Held dates are still released when they expire. Messages, calendar sync and payment checks run once a day instead of every few minutes.

Before taking real bookings, either:
- upgrade to Vercel Pro and copy `docs/vercel.pro.json` over `vercel.json` (every-minute schedules); or
- have an outside scheduler call `/api/cron/<job>` with the `CRON_SECRET` header at those intervals.
