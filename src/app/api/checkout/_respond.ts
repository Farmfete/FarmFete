import { ZodError } from "zod";
import { InvalidRequest, Unavailable } from "@/server/availability/engine";
import { GatewayError, PaymentsNotConfigured } from "@/server/payments/gateway";
import { AccessDenied, NotFound, NotSignedIn } from "@/lib/access/errors";

/** Maps domain errors to JSON responses for the checkout API (anything else is a 500). */
export async function respond<T>(fn: () => Promise<T>, status = 200): Promise<Response> {
  try {
    return Response.json(await fn(), { status });
  } catch (err) {
    if (err instanceof Unavailable) return Response.json({ error: err.message }, { status: 409 });
    if (err instanceof ZodError) return Response.json({ error: err.issues[0]?.message ?? "Check the details and try again", field: err.issues[0]?.path.join(".") }, { status: 400 });
    if (err instanceof InvalidRequest || err instanceof SyntaxError) return Response.json({ error: err.message }, { status: 400 });
    if (err instanceof PaymentsNotConfigured) return Response.json({ error: err.message }, { status: 503 });
    if (err instanceof GatewayError) return Response.json({ error: "Our payment provider didn't respond. Please try again in a minute." }, { status: 502 });
    if (err instanceof NotSignedIn) return Response.json({ error: "Please sign in again" }, { status: 401 });
    if (err instanceof AccessDenied || err instanceof NotFound) return Response.json({ error: "Not found" }, { status: 404 });
    throw err;
  }
}
