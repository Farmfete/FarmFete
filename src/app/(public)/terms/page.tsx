import type { Metadata } from "next";
import { termsPage } from "@/lib/legal/pages";
import { LegalPageView } from "@/components/site/legal-page";

export const metadata: Metadata = { title: "Terms of booking", alternates: { canonical: "/terms" } };

// access: public-static — legal notice, no data.
export default function Page() {
  return <LegalPageView page={termsPage()} />;
}
