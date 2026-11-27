"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { track } from "@/lib/analytics";

type Status = { code: string; status: string; paymentState: string; intent: string; amountPaise: number; checkIn: string; checkOut: string };
const inr = (p: number) => `₹${Math.round(p / 100).toLocaleString("en-IN")}`;

/**
 * Waits for the server to confirm the booking (webhook or the server's own check with
 * Razorpay). Polls for up to two minutes; the guest portal has the final word after that.
 */
export function PaymentStatus({ code, orderId }: { code: string; orderId: string }) {
  const [s, setS] = useState<Status | null>(null);
  const [tries, setTries] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const done = s && ["CONFIRMED", "PRE_ARRIVAL", "PAYMENT_CONFLICT", "CANCELLED"].includes(s.status);

  useEffect(() => {
    if (!code || !orderId || done || tries > 60) return;
    const t = setTimeout(() => {
      fetch(`/api/checkout/status?${new URLSearchParams({ code, orderId })}`)
        .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setS(j); })
        .catch((e) => setError(e.message))
        .finally(() => setTries((n) => n + 1));
    }, tries === 0 ? 0 : 2000);
    return () => clearTimeout(t);
  }, [code, orderId, done, tries]);

  useEffect(() => {
    if (s?.status !== "CONFIRMED") return;
    try {
      const key = `ff_purchase_${s.code}`;
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch { /* fine */ }
    track("purchase", { currency: "INR", value: Math.round(s.amountPaise / 100), transaction_id: s.code });
  }, [s]);

  if (!code || !orderId) return <p className="mx-auto max-w-3xl px-5 py-16 text-lg sm:px-8">This link is incomplete. Your bookings are in your <Link className="underline" href="/guest">guest page</Link>.</p>;
  return (
    <div className="mx-auto max-w-3xl px-5 py-14 sm:px-8" aria-live="polite">
      {s?.status === "CONFIRMED" || s?.status === "PRE_ARRIVAL" ? (
        <>
          <p className="font-display text-4xl">You&apos;re booked.</p>
          <p className="mt-3 text-lg">Booking <span className="font-semibold">{s.code}</span> is confirmed. We received {inr(s.amountPaise)}{s.paymentState === "PARTIALLY_PAID" ? "; we'll send a link for the balance a week before you arrive" : ""}.</p>
          <p className="mt-2 text-ink/75">A confirmation is on its way to your phone. Your guest page has the bill, your receipts and the pre-arrival form.</p>
          <Link href={`/guest/b/${s.code}`} className="btn btn-main mt-8 px-6 py-3">Open your booking</Link>
        </>
      ) : s?.status === "PAYMENT_CONFLICT" ? (
        <>
          <p className="font-display text-3xl">We have your payment — and we&apos;re on it.</p>
          <p className="mt-3 text-lg">The dates were taken by someone else while your payment was going through. Your money is safe with us; our manager will call you shortly to move your stay or refund you in full. Reference {s.code}.</p>
        </>
      ) : tries > 60 ? (
        <>
          <p className="font-display text-3xl">Still waiting for the bank.</p>
          <p className="mt-3 text-lg">Some UPI and netbanking payments take a few minutes. If your money left your account, your booking {code} will confirm on its own — check your <Link className="underline" href="/guest">guest page</Link> or WhatsApp. Nothing is lost.</p>
        </>
      ) : (
        <>
          <p className="font-display text-3xl">Confirming your payment…</p>
          <p className="mt-3 text-lg text-ink/80">This usually takes a few seconds. Please keep this page open.</p>
          {error ? <p className="mt-3 text-[#b3261e]">{error}</p> : null}
        </>
      )}
    </div>
  );
}
