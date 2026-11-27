import { ContentTabs } from "./tabs";

// access: shell — each Website Content page guards itself (content.manage).
export default function ContentLayout({ children }: LayoutProps<"/admin/content">) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Website content</h1>
          <p className="text-sm text-muted-foreground">Text, photos, FAQs and SEO for the public site. Changes go live as soon as you save.</p>
        </div>
        <a href="/" target="_blank" className="text-sm underline underline-offset-4">Open the website</a>
      </div>
      <ContentTabs />
      {children}
    </div>
  );
}
