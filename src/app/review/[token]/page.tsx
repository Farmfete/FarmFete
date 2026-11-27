import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { fontVariables } from "@/components/site/fonts";
import { reviewLink } from "@/server/reviews/public";
import { CATEGORIES, CATEGORY_LABEL } from "@/server/reviews/core";
import { GuestReviewForm, ThankYouPanel } from "@/components/reviews/guest-review-form";
import { formatDate } from "@/lib/format/dates";

export const metadata: Metadata = { title: "Review your stay", robots: { index: false, follow: false }, referrer: "no-referrer" };

// access: public-system — the signed link is the capability; see src/server/reviews/public.ts.
export default function ReviewPage({ params }: PageProps<"/review/[token]">) {
  return (
    <div className={`site ${fontVariables} min-h-screen bg-ivory font-text text-ink`}>
      <header className="bg-field px-5 py-5 text-ivory sm:px-8"><p className="mx-auto max-w-2xl font-display text-xl">FarmFete</p></header>
      <main className="mx-auto max-w-2xl px-5 py-10 sm:px-8">
        <Suspense fallback={<div className="h-96" aria-busy />}><Body params={params} /></Suspense>
      </main>
    </div>
  );
}

async function Body({ params }: { params: PageProps<"/review/[token]">["params"] }) {
  const { token } = await params;
  await connection(); // per request: the link's expiry is checked against the clock
  const s = await reviewLink(decodeURIComponent(token));
  if (s.state === "invalid") return <Note title="This link doesn't work">Please open the review link from your WhatsApp or email message. If it still doesn&apos;t open, reply to that message and we&apos;ll send a fresh one.</Note>;
  if (s.state === "expired") return <Note title="This link has expired">Review links last 60 days. Reply to our message if you&apos;d still like to tell us about your stay.</Note>;
  if (s.state === "early") return <Note title={`Hello ${s.firstName}`}>You can review your stay once you&apos;ve checked out. We&apos;ll send you the link the day after.</Note>;
  if (s.state === "done") return <ThankYouPanel firstName={s.firstName} thankYou={s.thankYou} again />;
  const intro = (
    <>
      <h1 className="font-display text-3xl leading-tight sm:text-4xl">How was your stay, {s.firstName}?</h1>
      <p className="mt-2 text-ink/75">{s.homes}, {formatDate(s.checkIn)} to {formatDate(s.checkOut)}. It takes about a minute.</p>
    </>
  );
  return <GuestReviewForm token={token} suggestedName={s.suggestedName} categories={CATEGORIES.map((k) => ({ key: k, label: CATEGORY_LABEL[k] }))} intro={intro} />;
}

function Note({ title, children }: { title: string; children: React.ReactNode }) {
  return (<><h1 className="font-display text-3xl">{title}</h1><p className="mt-3 text-lg text-ink/80">{children}</p></>);
}
