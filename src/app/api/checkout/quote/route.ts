// access: public-system — steps 2–3: live price with add-ons, meal plan and promo (no PII). See src/server/payments/checkout.ts.
import { checkoutQuote } from "@/server/payments/checkout";
import { respond } from "../_respond";

export async function POST(request: Request) {
  return respond(async () => checkoutQuote({ ...(await request.json()), property: process.env.NEXT_PUBLIC_DEFAULT_ORG_SLUG ?? "farmfete" }));
}
