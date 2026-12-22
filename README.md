# FarmFete website and dashboard

Next.js and Postgres. The public site is at `/`, the dashboard at `/admin`.

## Put it online
1. **Database:** create a Supabase project in Mumbai. Run `db/schema.sql` in its SQL editor (or `DATABASE_URL=... npm run db:setup`).
2. **Hosting:** import this code into Vercel and add the settings listed in `.env.example`. If you connect Supabase to Vercel through Supabase's own integration, the database setting fills in by itself. Redeploy after changing settings.
3. **Owner account:** open `/admin/setup` and enter your `SETUP_CODE`. This works once.
4. **Razorpay:** add a webhook to `https://farmfete.in/api/razorpay` for the `payment.captured` event, with the same secret as `RAZORPAY_WEBHOOK_SECRET`. Turn on automatic capture. Start with test keys; swap to live keys when a test booking works.
5. **Email:** verify farmfete.in in Resend, then add `RESEND_API_KEY` and `EMAIL_FROM`.
6. **Domain:** add farmfete.in in Vercel > Domains and copy its DNS records to your registrar.
7. In the dashboard, fill in Settings (GSTIN, business name, opening balances), add existing bookings, and add photos.

Without Razorpay keys, the booking page sends the guest's dates to WhatsApp instead.

## How it works
- **Double booking:** each villa has one database row per night, and a second one is refused. Entire Farm takes both villas.
- **Prices:** `lib/pricing.ts`. Rates and percentages are edited in Settings, dates on the calendar.
- **Payments:** a booking is confirmed only after Razorpay confirms the money. If someone pays after their 15 minutes and the dates have gone, the booking appears under "Needs your attention".
- **Refunds:** made in Razorpay, then recorded in the dashboard.
- **Accounts:** income counts at check-out, without GST. Advances are shown separately until then.

## Tests
`DATABASE_URL=postgres://.../ff_test npm test` (wipes that database, so its name must contain "test")

## Fonts
Space Grotesk and Newsreader: SIL Open Font License. Iwona: GUST Font License. Headings use Newsreader as a stand-in for The Youngest Serif, which needs a web licence. To switch, replace `public/fonts/newsreader.woff2`.
