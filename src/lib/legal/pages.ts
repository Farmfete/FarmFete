import { ID_RETENTION_DAYS, PRIVACY_NOTICE_VERSION } from "@/lib/privacy";

/**
 * Drafts of the legal pages, written for the Digital Personal Data Protection Act 2023, the
 * Consumer Protection (E-Commerce) Rules 2020 and Razorpay's website requirements.
 * DRAFT: have them reviewed by a lawyer before go-live (docs/DEPLOY.md, Risks). Values in
 * {curly braces} are filled from the environment (BUSINESS_* / GRIEVANCE_*), else shown as
 * "[to be filled]" so a gap is visible rather than invented.
 */
export type LegalSection = { heading: string; body: string[] };
export type LegalPage = { title: string; updated: string; intro: string; sections: LegalSection[] };

const v = (k: string) => process.env[k]?.trim() || "[to be filled]";
export const businessFacts = () => ({
  name: v("BUSINESS_LEGAL_NAME"), address: v("BUSINESS_ADDRESS"), email: v("BUSINESS_EMAIL"), phone: v("BUSINESS_PHONE"),
  grievanceName: v("GRIEVANCE_OFFICER_NAME"), grievanceEmail: v("GRIEVANCE_OFFICER_EMAIL"), courts: v("BUSINESS_JURISDICTION_CITY"),
});

export function privacyPage(): LegalPage {
  const b = businessFacts();
  return {
    title: "Privacy Policy", updated: `Version ${PRIVACY_NOTICE_VERSION}`,
    intro: `${b.name} ("FarmFete", "we") runs the FarmFete farmstay and this website. This notice explains what personal data we collect, why, how long we keep it, who we share it with and the rights you have under the Digital Personal Data Protection Act, 2023.`,
    sections: [
      { heading: "What we collect", body: [
        "When you enquire or book: your name, mobile number, email, the dates and the number of guests, the occasion and anything you tell us in messages.",
        "For your stay: the names and ages of the people staying, food preferences and allergies you share with us, vehicle numbers, and an ID for each adult guest (we keep the type of ID and its last 4 digits with your booking).",
        "Payments are made through Razorpay. We receive the payment reference and the amount; we never see or store your card, UPI PIN or bank login.",
        "Reviews you choose to write, and photos you add to them.",
        "On this website: an anonymous cookie that counts visits and remembers which link or campaign brought you here. It holds no name, phone or email. If Google Analytics or the Meta pixel are switched on, they set their own cookies.",
      ] },
      { heading: "Why we use it", body: [
        "To answer your enquiry, take and manage your booking, prepare your stay (rooms, meals, add-ons), collect payments and refunds, and send you messages about your booking by WhatsApp, SMS or email.",
        "To keep the legally required guest register and ID records, issue tax invoices and keep accounts.",
        "To ask about your stay afterwards and to improve the farmstay.",
        "Offers and greetings only if you have said yes to them; you can say no at any time (reply STOP, or use the link in the email).",
      ] },
      { heading: "Your consent", body: [
        "We ask for your consent on each form that collects your details. You can withdraw it at any time by writing to us; this does not affect what was done before, and we may still keep what the law requires us to keep (below).",
      ] },
      { heading: "How long we keep it", body: [
        `ID photos: deleted ${ID_RETENTION_DAYS} days after your stay ends (or after a cancellation).`,
        "Bookings, bills, payments and tax invoices: 8 years, as GST and income-tax law require.",
        "Enquiries that did not become a booking: up to 3 years, then deleted or anonymised.",
        "Marketing consent: until you withdraw it.",
      ] },
      { heading: "Who we share it with", body: [
        "Only the service providers that run FarmFete for us, under contract and only for these purposes: Supabase (database and file storage, hosted in Mumbai, India), Vercel (website hosting), Razorpay (payments), Resend (email), Meta (WhatsApp messages), Twilio or our SMS provider (text messages and sign-in codes), and Google / Meta if analytics are switched on.",
        "Online travel agencies you booked through (Airbnb, Booking.com, MakeMyTrip) already hold your booking under their own terms.",
        "Government authorities when the law requires it (for example the police or the Foreigners Regional Registration Office for foreign guests).",
        "We do not sell your data.",
      ] },
      { heading: "Your rights", body: [
        "You can ask what personal data we hold about you and get a copy, have it corrected or completed, or have it erased. Signed-in guests can download their data and ask for erasure from 'Your data' in the guest portal; anyone can write to the Grievance Officer below.",
        "Erasure removes your name, phone, email, birthday, ID documents, notes and messages. We keep the booking, bill, payment and tax records the law requires, without your contact details.",
        "You can nominate another person to exercise these rights if you die or become unable to.",
        "If you are not satisfied with our reply, you can complain to the Data Protection Board of India.",
      ] },
      { heading: "Children", body: ["Bookings are made by adults. We collect children's names and ages only from their parent or guardian, to plan the stay and meals."] },
      { heading: "Security", body: ["Data is encrypted in transit and stored in India. Staff see only what their role needs; ID photos are private and opened through short-lived links, and every view is logged."] },
      { heading: "Grievance Officer", body: [`${b.grievanceName}, ${b.grievanceEmail}. ${b.name}, ${b.address}. We reply within 7 days and resolve within 30 days.`] },
      { heading: "Changes", body: ["If we change this notice we update the version above; important changes are emailed to guests with upcoming bookings."] },
    ],
  };
}

export function termsPage(): LegalPage {
  const b = businessFacts();
  return {
    title: "Terms of booking", updated: "November 2026",
    intro: `These terms apply to bookings made with ${b.name} for stays, day visits and events at FarmFete, through this website, by phone or WhatsApp.`,
    sections: [
      { heading: "Your booking", body: [
        "A booking is confirmed when we receive the advance or full payment shown at checkout and send you a confirmation. Until then the dates are held for a short time only.",
        "Prices include the stay and the meals and add-ons you chose; GST is shown separately. The total and what is left to pay are on your confirmation and in the guest portal.",
        "Balance payments are due before arrival, as shown on your booking. Unpaid balances can be collected at check-in.",
      ] },
      { heading: "Guests and the house rules", body: [
        "The number of guests must match the booking; extra guests are charged at the published rate and only if there is room for them.",
        "Every adult guest shows a valid photo ID at check-in. Foreign nationals also show their passport and visa.",
        "The house rules apply to every guest and visitor. Damage beyond normal wear is charged, from the security deposit where one was taken.",
      ] },
      { heading: "Changes, cancellations and refunds", body: ["Changes are subject to availability and the price for the new dates. Cancellations and refunds follow the cancellation policy and the refund policy, which form part of these terms."] },
      { heading: "Our responsibility", body: [
        "We look after the farm with care, but guests use the pool, lawns, animals and facilities at their own risk, and children must be supervised at all times.",
        "If we must cancel (for example a natural disaster or a serious fault), we refund everything you paid or move your booking, as you prefer. We are not responsible for travel or other costs.",
      ] },
      { heading: "Law and disputes", body: [`These terms are governed by the laws of India. Disputes go first to our Grievance Officer (see the Privacy Policy); if unresolved, the courts at ${b.courts} have jurisdiction.`] },
      { heading: "Contact", body: [`${b.name}, ${b.address}. ${b.email} · ${b.phone}.`] },
    ],
  };
}

export function refundPage(): LegalPage {
  const b = businessFacts();
  return {
    title: "Refund policy", updated: "November 2026",
    intro: "How refunds work when a booking is cancelled or changed, and how security deposits are returned.",
    sections: [
      { heading: "How much is refunded", body: ["The amount depends on how far ahead you cancel, as set out in the cancellation policy. If we cancel, you get everything back."] },
      { heading: "How and when", body: [
        "Refunds go back to the way you paid: card, UPI or net banking through Razorpay, or bank transfer for cash and bank payments.",
        "We start the refund within 2 working days of the cancellation being confirmed. Razorpay refunds usually reach you in 5–7 working days, depending on your bank.",
        "You can follow the refund in the guest portal; we also message you when it is sent.",
      ] },
      { heading: "Security deposits", body: ["A refundable deposit, where asked for, is returned within 3 working days of check-out, less any damage or unpaid extras, which are listed on your bill."] },
      { heading: "Bookings made through an OTA", body: ["Bookings made on Airbnb, Booking.com or MakeMyTrip are refunded by that platform under its own policy."] },
      { heading: "Questions", body: [`${b.email} · ${b.phone}.`] },
    ],
  };
}
