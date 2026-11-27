/**
 * Privacy constants (DPDP Act 2023). The notice version is stored with every consent, so a later
 * change to the privacy notice can be traced. IDs: deleted this many days after check-out (the
 * brief's 90; PLAN §9 had 120: see ADR-0013).
 */
export const PRIVACY_NOTICE_VERSION = "2026-11";
export const ID_RETENTION_DAYS = Number(process.env.ID_RETENTION_DAYS || 90);

/** What a deletion keeps, and why (shown to the guest and stored on the request). */
export const RETENTION_EXCEPTIONS = [
  "Bookings, bills, payments, refunds and tax invoices are kept for 8 years, without your contact details, because GST and income-tax law require it.",
  "The accounting entries for those payments are kept for the same reason.",
  "If you're on our do-not-book list, that flag stays (without your contact details) to protect our staff and guests.",
];

/** The short notice shown beside every form that collects personal data. */
export const CONSENT_TEXT = "I agree that FarmFete may use these details to handle my enquiry or booking, as described in the Privacy Policy.";
