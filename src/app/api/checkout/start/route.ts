// access: public-system — step 4: hold + Razorpay order. Needs the phone verified by OTP in this browser
// (read from the auth session, never from the request body). See src/server/payments/checkout.ts.
import { cookies } from "next/headers";
import { readAttribution } from "@/lib/attribution";
import { getSessionPhone } from "@/lib/auth/session";
import { startCheckout } from "@/server/payments/checkout";
import { respond } from "../_respond";

export async function POST(request: Request) {
  return respond(async () => {
    const body = await request.json();
    const jar = await cookies();
    const session = await getSessionPhone();
    return startCheckout(
      { ...body, property: process.env.NEXT_PUBLIC_DEFAULT_ORG_SLUG ?? "farmfete" },
      { verifiedPhone: session.phone, authUserId: session.userId, attribution: readAttribution((n) => jar.get(n)?.value) },
    );
  }, 201);
}
