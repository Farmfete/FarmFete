import "server-only";
import { z } from "zod";
import { toE164 } from "@/lib/format/phone";

/** A guest identifies with a phone number or an email address. */
export function parseGuestIdentifier(input: string): { phone: string } | { email: string } | null {
  const raw = input.trim();
  if (raw.includes("@")) {
    const r = z.string().email().safeParse(raw.toLowerCase());
    return r.success ? { email: r.data } : null;
  }
  const phone = toE164(raw);
  return phone ? { phone } : null;
}

/** Same message whether or not we know the guest, so the form can't be used to probe. */
export const OTP_SENT_MESSAGE = "If we have a booking under these details, we've sent you a 6-digit code.";
