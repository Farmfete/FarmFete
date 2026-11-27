import type { Metadata } from "next";
import { privacyPage } from "@/lib/legal/pages";
import { LegalPageView } from "@/components/site/legal-page";

export const metadata: Metadata = { title: "Privacy Policy", alternates: { canonical: "/privacy" } };

// access: public-static — legal notice, no data.
export default function Page() {
  return <LegalPageView page={privacyPage()} />;
}
