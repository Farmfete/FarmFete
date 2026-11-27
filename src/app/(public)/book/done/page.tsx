import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHero } from "@/components/site/site-header";
import { PaymentStatus } from "@/components/site/checkout/payment-status";

export const metadata: Metadata = { title: "Your booking", robots: { index: false } };

// access: public-static — shell only; the status comes from /api/checkout/status (order id = capability).
export default function Done({ searchParams }: PageProps<"/book/done">) {
  return (
    <>
      <PageHero title="Thank you" />
      <Suspense fallback={<div className="mx-auto h-64 max-w-3xl" />}><Body searchParams={searchParams} /></Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: PageProps<"/book/done">["searchParams"] }) {
  const sp = await searchParams;
  const one = (k: string) => String((Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) ?? "");
  return <PaymentStatus code={one("code")} orderId={one("order")} />;
}
