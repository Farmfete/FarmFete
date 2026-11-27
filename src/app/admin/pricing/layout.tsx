import { PricingTabs } from "./tabs";

// access: shell — each pricing page guards itself (pricing.read to view, pricing.manage to edit).
export default function PricingLayout({ children }: LayoutProps<"/admin/pricing">) {
  return (
    <div className="space-y-4">
      <PricingTabs />
      {children}
    </div>
  );
}
