// access: public-system — the guest closed the payment window or the payment failed: release the hold now.
// Harmless if abused: only an unpaid hold for that order can be released, and a later capture still confirms.
import { abandonCheckout } from "@/server/payments/checkout";
import { respond } from "../_respond";

export async function POST(request: Request) {
  return respond(async () => abandonCheckout(await request.json()));
}
