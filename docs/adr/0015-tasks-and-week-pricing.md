# ADR-0015: Assigned tasks with photo proof, and week-by-week pricing

Status: accepted · 2026-11-28 · Amends ADR-0003 (dynamic pricing) and ADR-0008 (staff panels).

## Context

The owner asked for two things:

1. Set prices per villa for chosen weeks, and be able to edit seasons.
2. Assign tasks to named staff. They are notified, finish the task with a photo, and send it for checking. This must work from a manager's login too.

## Decisions

### Week by week (Admin → Pricing)

- Each week's change for a villa is one `Season` row:
  - `source` is `week:<unitId>:<monday>`, `kind` is SPECIAL and `priority` is 9;
  - it covers Monday night to Sunday night, the same Monday-to-Monday range shown on screen.
- A week change **replaces** any season or holiday on those nights for that villa, because the owner chose it for that week. Demand rules (occupancy, lead time, length of stay) still apply on top, within the villa's floor and ceiling. The planner's prices are before those rules and before GST.
- "Same for all villas" writes one row per villa. Setting a week again replaces its row; "Remove" deletes it.
- Week rows are hidden from the seasons list, which links to the planner instead.
- Seasons could already be edited. Each row now shows an Edit button, so it's visible.

### Assigned tasks

- Owners and managers (`task.manage`) assign tasks; staff (`task.work`) do them. New `Task` fields: `notes`, `photoRequired`, `submitNote`, `reviewNote` and `assignedByMembershipId`.
- Staff alerts can now go to named people (`membershipIds`) instead of whole roles, with their own link (`path`):
  - **assigned** → the assignee only;
  - **finished** → whoever assigned it, or the managers for system tasks;
  - **approved / sent back** → the assignee.
- After these actions the alerts are sent at once (`flushNotifications` in `after()`), not at the next scheduled run. This matters on the Vercel free plan, where scheduled jobs run once a day.
- **Finishing:** "Send for checking" stores photos as private `TaskEvidence`, plus an optional note. If a photo is required, at least one must be sent. The old one-tap "Done" refuses photo tasks.
- **Checking (Approvals):** photos, the instructions and the staff note are shown. The checker can approve, or send the task back with a reason (`REOPENED`, `reopenCount` + 1). Nobody checks their own task except the Owner. The task board links to Approvals rather than approving without seeing the photos.
- The task board is also in the Owner's admin menu (Tasks).
