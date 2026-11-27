# ADR-0008: Staff phone panels — caretaker, kitchen, SOPs, offline

Status: accepted (20 Nov 2026)

## Context

The caretaker and kitchen work from cheap Android phones, often in Hindi and on a weak signal. They need today's work at a glance, check-in and check-out without typing, money collected correctly, kitchen changes they must acknowledge, purchases with bill photos, and "what to do if…" help next to the screen they're on.

## Decisions

1. **Where.** The panels stay in `/staff` with role tabs:
   - Caretaker: Guests · Tasks · Cash · Help · Me.
   - Kitchen: Meals · Prep · Buy · Help · Me.

   Pages are server-rendered with small client islands (steppers, choice buttons, camera inputs). Touch targets are at least 56 px. Language is a cookie toggle (`ff_lang`); caretaker and kitchen start in Hindi. Words live in `src/lib/i18n/staff.ts`.
2. **Access pattern.** `src/server/caretaker/desk.ts` (allowlisted) guards each op with the caller's permission and proves through RLS that the booking is visible. It then reads and writes as the system, because the work touches folios, the ledger and the kitchen board. Every write is audited as the staff member, and the manager is alerted wherever money moves.
3. **Amount to collect** = bill due − bill payments already taken but waiting for verification + security deposit still to take (asked − received − pending).
4. **Actual headcount at check-in.**
   - More people: the pricing engine prices the stay twice at today's rates (booked party vs actual party, same home and dates). The difference (with its GST) goes on the stay bill as one line. A later change re-prices the stay from the actual party and replaces that line, so nothing is charged twice.
   - The booking's party is updated, meals are re-planned (the kitchen gets a "what changed"), and the manager is alerted.
   - Fewer people: recorded and re-planned. A refund is the manager's call, so nothing is refunded automatically.
   - A party over the home's limit can't be priced: no charge is added and the alert says so.
5. **Payments stay maker-checker.** The caretaker records cash, or UPI with a UTR, through the back-office `recordPayment`. A different person verifies.
6. **Check-in** is allowed with money still due; the manager is told what wasn't collected.
7. **Check-out** needs the inspection checklist first. It runs as the system, because cancelling the remaining meals is a kitchen-board write the caretaker's role lacks. Money still open alerts the manager, who closes the booking. The tax invoice is issued when the guest downloads the bill or the manager acts, not by the caretaker.
8. **Deposit at check-out.**
   - The caretaker may use the deposit for unpaid charges. This is capped by what the whole bill still owes, so a stay paid in excess covers extras first.
   - The rest goes back in cash from the caretaker's *own* cash account, or is left for the manager to send by bank.
   - A deposit not yet verified can only go back whole: the receipt is marked REVERSED and nothing is posted. Deducting from it needs verification first.
   - Ledger effects are as in ADR-0007: Dr 2030 / Cr revenue + GST when applied; Dr 2030 / Cr cash when returned.

   This is the one place the caretaker moves money without `payment.verify`. The controls are: own cash only, a manager alert with the split, and the daily cash count.
9. **Damages.** Photos are required. The caretaker's cost becomes a DAMAGE line with no GST, and the manager is alerted to check it (and void it in the back office if wrong). An `Incident` row keeps the photos.
10. **Extras on the spot.**
    - Add-ons are priced by the engine for this stay (just that line) and put on the extras bill.
    - Extra plates update the meal's counts; the manager is told to charge them. There is no per-meal price in the rate card yet.
    - Both reach the kitchen, caretaker and manager as "what changed" events with old → new, acknowledge required (escalated after the set time). The notification planner now accepts pre-computed changes on `booking.changed`.
11. **Incidents.** New `Incident` model with kinds DAMAGE, NOISE_RULES, POWER, WATER, MEDICAL, SAFETY, GUEST_COMPLAINT, LOST_FOUND and OTHER, plus private photos.
    - Medical and safety are raised to HIGH and alert the manager and the owner.
    - Kitchen sees its own incidents; caretaker and managers see all.
    - Photos are served through a guarded route.
12. **Closing cash count.** New `CashCount` model, one per cash account per day; a re-count replaces it.
    - The count is blind: expected = posted journal balance of the custodian's cash account + their cash receipts awaiting verification, shown only after saving.
    - Any difference alerts the manager and owner. A DB check keeps variance = counted − expected.
    - This is what the accounts module (Prompt 11) reconciles against.
13. **Kitchen.**
    - Reads run as the kitchen's DB role, which has no money columns and no contact details.
    - Meals: breakfast, lunch, hi-tea (`SNACKS`), BBQ (new enum value) and dinner.
    - Serving times come from `Property.mealTimes`, with a per-meal override `MealService.servingTime`.
    - `MealService.menuPackage` records the meal plan or meal add-on. `AddOn.mealType` makes an add-on (BBQ) a planned meal on the arrival evening.
    - The prep sheet totals across bookings per meal and prints on one page.
    - Purchases become `Expense` rows (SUBMITTED, account 5010, vendor upserted, bill photo or a reason, idempotent per request key), and the manager is alerted to approve.
    - Kitchen screens show no amounts: purchase lists omit them, and only the entry form takes the bill amount.
14. **SOPs.** New `Sop` model, editable by the Owner (Admin → SOPs).
    - 11 starting procedures are created the first time the library is opened. The text is generic, so the Owner should adapt names, numbers and rules.
    - SOPs are role-filtered. "Who to call" resolves the manager and owner from the staff list, the guest from the booking (never for the kitchen), or uses fixed numbers (108, 112).
    - Buttons come from a fixed action registry (`src/lib/sop/actions.ts`) and open the right screen. SOP links are shown on arrivals, check-in, check-out, extras, incidents and kitchen.
15. **Offline = read-only copy.**
    - `/api/staff/offline` returns this person's snapshot: guests and amounts (caretaker), prep sheets and alerts (kitchen), tasks and all SOPs in both languages.
    - The phone refreshes it every 10 minutes while online, and keeps it in localStorage tied to the user.
    - With no signal, the service worker serves `/staff/offline`. Build assets are cached so that page works.
    - Nothing can be written offline. The copy is wiped on sign-out or when the session is no longer valid.

## Overrides of PLAN (flagged per §0)

- **T8 check-in preconditions**: "paid" and "unit READY" are shown (warning, manager alert), not enforced.
- **Deposit return by the caretaker** (decision 8), instead of only a verifier.
- **T13 no-show**: still the manager's action. The SOP tells the caretaker to inform the manager.

## Consequences

- Migration `20261125090000_staff_panels`:
  - Adds IncidentKind, BBQ, the Incident / CashCount / Sop tables and the meal columns.
  - On an existing database, the Owner must mark the barbecue add-on as a meal in Admin → Add-ons. A new enum value can't be used in the same migration, and the seed does it for new databases.
- Tests: `tests/integration/staff-panels.test.ts` (14 cases) plus nav and guard-coverage updates.
- Not done:
  - Writing while offline (queue and sync).
  - Per-home inspection checklists (the list is fixed in code).
  - Pricing for extra plates.
  - Undo check-in/out.
  - A test on a real low-end phone.
