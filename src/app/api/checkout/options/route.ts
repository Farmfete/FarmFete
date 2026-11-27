// access: public-system — step 1 of checkout: free homes and their prices (no PII). See src/server/payments/checkout.ts.
import { checkoutOptions } from "@/server/payments/checkout";
import { respond } from "../_respond";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  return respond(() => checkoutOptions({
    property: process.env.NEXT_PUBLIC_DEFAULT_ORG_SLUG ?? "farmfete", checkIn: q.get("checkIn"), checkOut: q.get("checkOut"),
    adults: q.get("adults"), childAges: (q.get("children") ?? "").split(",").filter(Boolean), pets: q.get("pets") ?? 0,
  }));
}
