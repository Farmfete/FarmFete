# ADR 0003 — Dynamic pricing

Date: 19 Nov 2026 · Status: accepted (review welcome)

## Decisions

| Topic | Before | Built | Why |
|---|---|---|---|
| Engine | Planned "golden-file price tests" | **`quotePrice(input, config)` is pure** (no DB, no clock; "today" is an input). The server loads the config in the caller's transaction | Every layer can be unit-tested exhaustively, and a stored snapshot reproduces the quote exactly |
| Rate plans | Unit × meal plan (16 plans) + SeasonRate / DailyRate | **Rate plans are channel plans** (Direct / OTA / Corporate, ± % on top). Unit rates per booking type hold base, Fri/Sat/Sun, extra-guest, floor, ceiling. Meals are priced per person per night (C9), not baked into plans. `SeasonRate` and `DailyRate` are gone; dated rates are `RateOverride` (with a reason) | Matches your layers 1, 2, 7, 10 and "separate rate plans per channel" without a combinatorial plan list |
| Direct cheapest | — | Saving any active plan below Direct is refused; Direct can't be switched off | Your brief |
| Where channel applies | — | After seasons, before occupancy/lead/LOS | Percent rules then compound on the channel price; flat season amounts aren't marked up twice |
| Overlapping seasons | — | **One season per night**: highest priority, then the shortest span. Festivals are pre-loaded at priority 1, long weekends at 0 | Diwali inside a peak season shouldn't stack +25% on +20% |
| Occupancy | "45% of inventory booked" | Leaf units (cottages) with a live booking, hold or channel stay ÷ active cottages, per night. Blocks aren't demand. Applies to the units still free | One number staff can check on the calendar |
| Minimum stay | Per date | A stay must meet the **longest minimum of any night it covers** (seasons and stay rules), so a 1-night stay on the Sunday of a long weekend is caught too. Closed to arrival / departure are checked on the check-in / check-out dates | Stricter reading; easy to relax |
| Discounts | — | Promo (8) then repeat-guest (9) are booking-level, spread over the nights pro rata, on room nights only (not meals, extras, add-ons), and **never below the floor** (10). Manual adjustments come last, need a reason, managers are capped (default 10%, C11), and the owner may go below the floor (recorded) | "Floor" protects against stacked automation; a deliberate, reasoned owner decision is allowed |
| Rounding | — | Room rate per night rounded to the rupee after layer 6; tax per line half-up to the paisa; totals are sums of lines | Clean prices; totals always add up |
| GST | 5% placeholder | Slab on **value per unit per day after discounts**: ≤ ₹7,500 → 5%, above → 18%; meals follow the room (composite supply); add-ons by category. Marked **provisional** while the tax profile is DRAFT | PLAN.md Q5 default; awaits the CA |
| Locking the price | Quotes planned | Every manual and online hold saves an **ACCEPTED quote** (input + config snapshot + lines) and links it to the booking. Triggers refuse any change to an accepted quote's amounts, inputs, rule version or lines, and refuse deleting it | "Rule changes never alter confirmed bookings", enforced by the database, not just by convention |
| Stay rules vs staff | — | The website refuses restricted stays; staff can hold them with a reason, stored on the quote | Your example rules, with an audited escape hatch |
| Guest sign-in / repeat guest | — | `isRepeatGuest()` returns false until the CRM module (Prompt 9); the rule is seeded **off** | Hook only, as asked |

## Migration `20261120090000_dynamic_pricing`
- Refuses to run if rate plans, pricing rules or seasons already exist (old unit × meal-plan rate plans have no faithful mapping). Run `npm run db:reset`. There's no production data.
- `20261119090000_units_availability` is now `FROZEN`, so its composed `migration.sql` never changes again.
- CHECKs: positive rates, floor ≤ ceiling, override and stay-rule reasons (≥ 3 chars), stay-rule effects and weekdays, season ranges, rule guard-rails, coupon values, manager cap 0–100%.

## Open items
- **All rates and percentages are placeholders** until Shivam's rate card (Q2). Holiday dates follow the DoPT lists. Moon-dependent dates can move a day; Holi 2027 is 23 Mar in the DoPT list, 22 Mar in some panchangs.
- Promo usage is counted at confirmation (payments module); a hold doesn't consume it.
- Price changes on an existing booking (date change, extra guest) will issue a new quote version and supersede the old one; that flow comes with bookings & payments.
- Caretakers can see a booking's locked price (they hold `folio.read` to collect at checkout); they can't use the pricing tools. Kitchen sees no prices.
