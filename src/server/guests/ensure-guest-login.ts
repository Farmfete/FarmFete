import type { PrismaClient } from "@/generated/prisma/client";
import type { AuthProvisioner } from "@/server/auth/provisioner";

/**
 * Guests have no passwords and never sign up. Their login is created automatically the
 * first time a booking is made for them; afterwards they sign in with an OTP sent to the
 * phone or email on their contact record.
 *
 * Runs with the system client: creating an auth identity is a system action triggered by a
 * booking the caller was already authorised to create.
 */
export async function ensureGuestLogin(
  db: Pick<PrismaClient, "contact">,
  provisioner: AuthProvisioner,
  contactId: string,
): Promise<{ authUserId: string; created: boolean }> {
  const contact = await db.contact.findUniqueOrThrow({
    where: { id: contactId },
    select: { id: true, authUserId: true, email: true, phoneE164: true, firstName: true, lastName: true },
  });
  if (contact.authUserId) return { authUserId: contact.authUserId, created: false };
  if (!contact.email && !contact.phoneE164) {
    throw new Error(`contact ${contactId} has neither phone nor email; cannot create a guest login`);
  }
  const authUserId = await provisioner.createGuestUser({
    email: contact.email,
    phone: contact.phoneE164,
    name: [contact.firstName, contact.lastName].filter(Boolean).join(" "),
  });
  // Conditional update: if two bookings race, the first link wins and both see the same id.
  const res = await db.contact.updateMany({ where: { id: contactId, authUserId: null }, data: { authUserId } });
  if (res.count === 0) {
    const again = await db.contact.findUniqueOrThrow({ where: { id: contactId }, select: { authUserId: true } });
    return { authUserId: again.authUserId!, created: false };
  }
  return { authUserId, created: true };
}

/** Booking-engine hook: call after a booking is created. Ensures the guest can sign in. */
export async function onBookingCreated(
  db: Pick<PrismaClient, "contact" | "booking">,
  provisioner: AuthProvisioner,
  bookingId: string,
) {
  const booking = await db.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { contactId: true } });
  return ensureGuestLogin(db, provisioner, booking.contactId);
}
