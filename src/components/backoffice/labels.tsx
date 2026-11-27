import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export const SOURCE_LABEL: Record<string, string> = {
  WEBSITE: "Website", PHONE: "Phone", WHATSAPP: "WhatsApp", WALK_IN: "Walk-in", REFERRAL: "Referral", AGENT: "Agent / corporate", CHANNEL: "OTA", IMPORT: "Imported",
};

export const CHANNEL_LABEL: Record<string, string> = {
  DIRECT: "Direct", AIRBNB: "Airbnb", BOOKING_COM: "Booking.com", MAKEMYTRIP: "MakeMyTrip", AGODA: "Agoda", FAMILYFARMS: "FamilyFarms", OTHER: "Other OTA",
};

export const METHOD_LABEL: Record<string, string> = {
  GATEWAY: "Razorpay", CASH: "Cash", UPI_TO_BANK: "UPI", BANK_TRANSFER: "Bank transfer", CARD_POS: "Card (POS)", CHEQUE: "Cheque", CHANNEL_PAYOUT: "OTA payout",
};

export const PURPOSE_LABEL: Record<string, string> = { STAY: "Stay", EXTRAS: "Extras", SECURITY_DEPOSIT: "Security deposit", EVENT: "Event", OTHER: "Other" };

const STATUS: Record<string, { label: string; tone: string }> = {
  AWAITING_PAYMENT: { label: "Awaiting payment", tone: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" },
  HELD: { label: "Held", tone: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" },
  CONFIRMED: { label: "Confirmed", tone: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" },
  PRE_ARRIVAL: { label: "Pre-arrival", tone: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" },
  CHECKED_IN: { label: "In house", tone: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200" },
  CHECKED_OUT: { label: "Checked out", tone: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200" },
  CLOSED: { label: "Closed", tone: "bg-muted text-muted-foreground" },
  HOLD_EXPIRED: { label: "Hold lapsed", tone: "bg-muted text-muted-foreground" },
  CANCELLED: { label: "Cancelled", tone: "bg-muted text-muted-foreground line-through" },
  NO_SHOW: { label: "No-show", tone: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200" },
  PAYMENT_CONFLICT: { label: "Payment conflict", tone: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200" },
};

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status.toLowerCase(), tone: "" };
  return <Badge variant="secondary" className={cn("font-medium", s.tone)}>{s.label}</Badge>;
}
