# ADR 0002 — Property & Units and the availability engine

Date: 18 Nov 2026 · Status: accepted (review welcome)

## Decisions

| Topic | Before (PLAN.md v2 / ADR 0001) | Built | Why |
|---|---|---|---|
| What guests book | A **Product** layer ("Entire Farm" product = 3 units) between bookings and units | **Units form a one-level tree.** A `WHOLE_PROPERTY` unit is the parent of cottages / rooms / lawns. Bookings point at a unit through `BookingUnit`. `Product`, `ProductUnit`, `ProductAmenity` are gone; rate plans hang off units | Your brief defines "whole property" as a unit type that blocks its children and vice versa. A tree states that directly; products duplicated it |
| How "whole blocks child" is enforced | Product claims all its units | **Claims are only allowed on leaf units** (trigger `fn_claim_rules`). Claiming a parent claims every child, so the existing per-unit exclusion constraint `rc_no_overlap` makes both directions conflict, inside Postgres, with no extra locking | One rule, enforced by the database, race-free by construction |
| Tree shape | — | Trigger `fn_unit_tree`: one level only; a parent must be `WHOLE_PROPERTY`; a whole-property unit can't have a parent; a unit with live claims can't become a parent | Keeps leaf-claiming correct when the owner reorganises units |
| Turnover buffer | Applied to every claim | Applies to stays (bookings, holds, channel reservations), **not to blocks** | A repair ending at check-out time shouldn't push the next guest two hours later |
| Hold expiry | Sweeper job | **Expired = free immediately.** Reads ignore expired holds; `claimUnits` releases expired holds in its way before claiming; a sweeper runs every minute to set bookings to `HOLD_EXPIRED` | No window where a dead hold blocks a sale |
| 24-hour check | DB compared expiry to `now()` | Compared to `clock_timestamp()` + 2 min grace | `now()` is the transaction start; the app computes the expiry a moment later, so a full 24 h hold failed by milliseconds (found by the new tests) |
| Online checkout | — | `src/server/availability/public.ts` runs with the system role (`// access: public-system`), exposes no PII, and returns 409 on a clash | Guests aren't signed in yet at checkout; the coverage test lists every system-role entry point |
| Unit edits | Unit writes: `inventory.manage` | Structure is **owner-only** (`property.manage`). Managers keep `inventory.manage` on units only for housekeeping `readiness`; trigger `fn_unit_owner_fields` refuses any other column change by a non-owner role | Your brief: property settings are Owner. Housekeeping still needs to mark rooms ready |
| Who writes claims | Any code with access | **Only `engine.ts`** (unit test fails otherwise). The seed books through the engine too | One place for availability rules |
| iCal | Planned | Per-unit export token; per-connector export that omits that channel's own bookings (no echo); import every 15 min; imported bookings are `CHANNEL` claims shown as **blocked** with the channel; clashes kept as `CONFLICT`; vanished events cancelled; fetch failures recorded, nothing cancelled | Matches "imported bookings shown as blocked with source". A clash needs a person |
| Feed URL safety | — | Import URLs must be `https://` on a public host; 15 s timeout, 2 MB cap | The server fetches URLs the owner pastes |
| Guest sign-in | Created on first booking | Created at **confirmation**, not at hold | An expired hold shouldn't leave an account behind. The payments module calls `ensureGuestLogin()` when it confirms |
| Bank details | — | Stored on `LegalEntity`; the full account number is never sent to the browser or the audit log (masked) | Invoices need it; screens don't |

## Migration `20261119090000_units_availability`
- Generated with the offline WASM differ, then corrected by hand: `ProductKind` is **renamed** to `BookingKind` (not dropped and re-added, which would wipe `Booking.kind`).
- It **refuses to run if any `Unit` or `Booking` rows exist** and tells you to `npm run db:reset`. There's no production data, and an automatic Product → Unit mapping would be guesswork.
- `prisma/sql/` is now one folder per migration plus `rls.generated.sql`, which `tools/compose-sql-migration.mjs` appends to the latest migration. The first migration's folder is `FROZEN`.

## Open items
- Rates, capacities, add-on prices and the 5% tax are still placeholders (PLAN.md §7).
- The cancellation policy stays `PROPOSED` until you approve it on `/admin/property`; refund automation stays off under DEC-04.
- `checkoutHoldMinutes` (15) has no settings field yet; it's a property column, changeable when DEC confirms the number.
- Channel bookings arrive as `PENDING_APPROVAL` reservations that already block the dates. Turning them into full guest bookings (for meals and folios) comes with the OTA workflow.
- One property per staff member for now (`currentPropertyId`); the property picker is R3.
