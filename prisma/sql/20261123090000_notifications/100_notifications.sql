-- ── Notifications (ADR-0006) ──────────────────────────────────────────

-- Acknowledge-required alerts are always addressed to one staff member.
ALTER TABLE "Notification" ADD CONSTRAINT ntf_ack_member CHECK (NOT "ackRequired" OR "membershipId" IS NOT NULL);
ALTER TABLE "Notification" ADD CONSTRAINT ntf_audience CHECK ("audience" IN ('guest', 'staff'));
ALTER TABLE "GuestInfo" ADD CONSTRAINT gi_escalation CHECK ("alertEscalationMinutes" BETWEEN 5 AND 1440);
ALTER TABLE "GuestInfo" ADD CONSTRAINT gi_digest_hour CHECK ("digestHour" BETWEEN 0 AND 23);
