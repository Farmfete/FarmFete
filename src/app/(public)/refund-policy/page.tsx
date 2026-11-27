import type { Metadata } from "next";
import { refundPage } from "@/lib/legal/pages";
import { LegalPageView } from "@/components/site/legal-page";

export const metadata: Metadata = { title: "Refund policy", alternates: { canonical: "/refund-policy" } };

// access: public-static — legal notice, no data.
export default function Page() {
  return <LegalPageView page={refundPage()} />;
}
