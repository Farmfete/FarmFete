import { QuotePreviewPage } from "@/components/pricing/quote-preview";

// access: previewQuote (pricing.read): Manager views and quotes; Owner edits in /admin/pricing
export default function StaffQuote({ searchParams }: PageProps<"/staff/quote">) {
  return <QuotePreviewPage base="/staff" searchParams={searchParams} />;
}
