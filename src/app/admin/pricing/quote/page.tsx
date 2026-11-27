import { QuotePreviewPage } from "@/components/pricing/quote-preview";

// access: previewQuote (pricing.read)
export default function AdminQuote({ searchParams }: PageProps<"/admin/pricing/quote">) {
  return <QuotePreviewPage base="/admin" searchParams={searchParams} />;
}
