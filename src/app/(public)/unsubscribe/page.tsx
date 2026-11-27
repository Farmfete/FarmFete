import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHero } from "@/components/site/site-header";
import { contactFromUnsubscribeToken, unsubscribe } from "@/server/notify/webhooks";

export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false } };

async function confirm(form: FormData) {
  "use server";
  await unsubscribe(String(form.get("t") ?? ""));
  const { redirect } = await import("next/navigation");
  redirect(`/unsubscribe?done=1`);
}

// access: public-system — the link carries an HMAC token for one contact; only marketing consent changes.
export default function Unsubscribe({ searchParams }: PageProps<"/unsubscribe">) {
  return (
    <>
      <PageHero title="Unsubscribe" />
      <Suspense fallback={<div className="h-48" />}><Body searchParams={searchParams} /></Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: PageProps<"/unsubscribe">["searchParams"] }) {
  const sp = await searchParams;
  const t = String(sp.t ?? "");
  if (sp.done) return <p className="mx-auto max-w-2xl px-5 py-14 text-lg sm:px-8">Done. You won&apos;t get offers or greetings from us any more. Messages about bookings you make still reach you.</p>;
  if (!contactFromUnsubscribeToken(t)) return <p className="mx-auto max-w-2xl px-5 py-14 text-lg sm:px-8">This link isn&apos;t valid. Reply STOP on WhatsApp, or write to us, and we&apos;ll take you off the list.</p>;
  return (
    <form action={confirm} className="mx-auto max-w-2xl px-5 py-14 sm:px-8">
      <input type="hidden" name="t" value={t} />
      <p className="text-lg">Stop birthday and anniversary wishes and offers from FarmFete, by email and WhatsApp? Messages about your bookings will still arrive.</p>
      <button className="btn btn-main mt-6 px-6 py-3">Unsubscribe</button>
    </form>
  );
}
