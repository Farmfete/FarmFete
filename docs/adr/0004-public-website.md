# ADR 0004 — Public website and Website Content

Date: 19 Nov 2026 · Status: accepted (review welcome)

## Brand
There is no `/brand` folder and CLAUDE.md has no brand section; the only recorded decision is H4: **green / ivory / navy**. Built from that:
- **Colours:** field green `#2E5134` and canopy `#1D3523` carry the surfaces; ivory `#F5F3E6` is reading paper only; navy `#1E2B45` is the ink and the night strip; marigold `#E8A13A` (garlands, celebrations) is the only accent, used for actions and free-night dots.
- **Type:** Young Serif for display and Hanken Grotesk for text, both self-hosted from npm (`@fontsource`).
- **Signature element:** the night strip. The next 30 nights are columns showing free homes and the lowest price; tap two nights to see each free home priced for your group.
- Replace or adjust once brand files exist; the tokens live in one place (`globals.css`, `@theme`).

## Decisions

| Topic | Built | Why |
|---|---|---|
| Content model | `Page.blocks` holds each page's editable text, defined once in `src/lib/content/pages.ts` (used by the site, the admin form and the seed). `ContentItem` holds highlights, experiences, event types and the Instagram strip; `SiteSettings` holds contact channels, analytics ids, hero, location distance and the exit offer. Gallery tags live on `MediaAsset` (`area`, `season`, `showInGallery`, `caption`). FAQs gain `category` and `isFeatured` | All content editable in Admin without a CMS dependency; per-page fields stay typed and validated |
| Public reads | `siteData()` runs as the **anonymous database role**, so RLS limits it to published pages, FAQs and items, consented and owner-published reviews, APPROVED policies, active units and non-private photos. Tests prove it | The site can't leak drafts or private files even if a query is wrong |
| Live prices | Night strip, search, booking request and checkout all call the pricing engine (public-system module, no PII) | One price everywhere; the "from" price is the real lowest 1-night Direct rate |
| Booking flow | `/book` shows the full quote and sends a **booking request** (an enquiry with dates, home and quoted price) | Online payment isn't built yet (payments module). Holding dates for 15 minutes with no way to pay would just block inventory. The request becomes "hold + pay" when payments land |
| Caching | `'use cache'` + `cacheTag("site" / "pricing" / "availability")`; Admin edits call `updateTag`, so changes are live immediately; hourly at most otherwise. Today-dependent parts sit in `<Suspense>` after `connection()`, with fallbacks that reserve their exact space (CLS 0) | SSR/ISR without stale content or layout shift |
| Attribution | Proxy writes `ff_ft` (first touch, 90 days) and `ff_lt` (last touch, 30 days) httpOnly cookies on campaign or outside-referrer landings; enquiries store both plus the page; bookings store them in `Booking.attribution` | Source tracking on every enquiry and booking, no personal data in the cookies |
| Analytics consent | GA4 and Pixel scripts load only after "Allow" (stored per browser). `purchase` fires once per booking in the guest portal when the booking is confirmed (= paid, B3/B5) | DPDP: consent before tracking; a purchase is only real once paid |
| Missing facts | Address, distance, phone, email and WhatsApp are hidden until set (the seed has placeholders). The Admin checklist lists them | No invented facts on a public page |
| Photos | Until real photos are uploaded, every slot shows an **illustrated plate** (flat hills, sun or moon, one motif), plainly an illustration | Never pass an illustration or stock photo off as the property |
| Exit offer | Optional and off by default; desktop only; shown once; its promo must exist in Pricing | Asked for as optional; shouldn't annoy mobile visitors |
| Performance | Admin fonts (Geist) are no longer preloaded on public pages; local uploads no longer trace the whole project into the server bundle | Mobile Lighthouse: performance 95–100, accessibility, best practices and SEO 100 on the pages tested |

## Migration `20261121090000_public_site`
Additive only (no reset needed). `20261120090000_dynamic_pricing` is now `FROZEN`. CHECKs validate WhatsApp (E.164), GA4 id, Pixel id, Instagram handle, hero video and item links (https or site-relative), distance and enquiry date order.

## Open items
- **Real photos** (hero, each home, gallery), WhatsApp number, address, map pin, distance from the nearest city: see the Admin checklist.
- Reviews show published ones today. Prompt 10 adds collection and moderation.
- The Query Directory screens (Prompt 9) will list these WEBSITE enquiries with their source.
- When payments land, `/book` switches from "request" to "hold + pay"; `begin_checkout` stays where it is and `purchase` already fires on confirmation.
