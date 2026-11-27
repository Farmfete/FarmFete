"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { loadRazorpay, type RazorpayHandlerResponse } from "@/lib/payments/razorpay-client";

const inr = (p: number) => `₹${Math.round(p / 100).toLocaleString("en-IN")}`;

/** Pays what's due through Razorpay. The booking updates when Razorpay tells the server, not when this window closes. */
export function PayBalance({ code, balancePaise }: { code: string; balancePaise: number }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "opening" | "open" | "checking">("idle");
  const [msg, setMsg] = useState<string | null>(null);

  async function pay() {
    setState("opening");
    setMsg(null);
    try {
      const r = await fetch("/api/guest/pay-balance", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      await loadRazorpay();
      const rzp = new window.Razorpay!({
        key: j.keyId, order_id: j.orderId, amount: j.amountPaise, currency: "INR", name: "FarmFete", description: `Balance for ${code}`,
        prefill: j.prefill, theme: { color: "#2e5134" },
        handler: async (resp: RazorpayHandlerResponse) => {
          setState("checking");
          await fetch("/api/checkout/callback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orderId: resp.razorpay_order_id, paymentId: resp.razorpay_payment_id, signature: resp.razorpay_signature }) }).catch(() => {});
          setMsg("Thank you — payment received. It can take a minute to show here.");
          router.refresh();
          setState("idle");
        },
        modal: { ondismiss: () => setState("idle") },
      });
      rzp.on("payment.failed", (e) => setMsg(e.error?.description ?? "That payment didn't go through. Try another method."));
      setState("open");
      rzp.open();
    } catch (e) {
      setMsg((e as Error).message || "Couldn't start the payment.");
      setState("idle");
    }
  }

  return (
    <div>
      <Button size="lg" className="w-full sm:w-auto" disabled={state !== "idle"} onClick={pay}>
        {state === "opening" ? "Opening…" : state === "checking" ? "Confirming…" : `Pay ${inr(balancePaise)} now`}
      </Button>
      {msg ? <p role="status" className="mt-2 text-sm">{msg}</p> : null}
    </div>
  );
}
