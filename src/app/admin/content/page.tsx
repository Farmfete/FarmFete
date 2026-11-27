import Link from "next/link";
import { CircleAlert, CircleCheck } from "lucide-react";
import { contentOverview, COLLECTION_LABEL, COLLECTIONS } from "@/server/site/admin";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

// access: contentOverview (content.manage)
export default async function ContentOverview() {
  const o = await contentOverview.page();
  return (
    <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
      <Card>
        <CardHeader><CardTitle className="text-base">Pages</CardTitle></CardHeader>
        <CardContent>
          <ul className="divide-y">
            {o.pages.map((p) => (
              <li key={p.slug} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <Link href={`/admin/content/pages/${p.slug}`} className="font-medium underline-offset-4 hover:underline">{p.name}</Link>
                  <p className="text-xs text-muted-foreground">{p.path} · {p.row?.seoTitle ?? p.seoTitle}</p>
                </div>
                {p.row?.status === "PUBLISHED" ? <Badge variant="secondary">Live</Badge> : <Badge variant="outline">Default text</Badge>}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <div className="space-y-6">
        <Card>
          <CardHeader><CardTitle className="text-base">Before you launch</CardTitle></CardHeader>
          <CardContent>
            {o.todo.length ? (
              <ul className="space-y-2 text-sm">
                {o.todo.map((t) => (
                  <li key={t.label} className="flex gap-2">
                    <CircleAlert className={`mt-0.5 size-4 shrink-0 ${t.important ? "text-destructive" : "text-muted-foreground"}`} aria-hidden />
                    <Link href={t.href} className="underline-offset-4 hover:underline">{t.label}</Link>
                    {!t.important ? <span className="text-muted-foreground">(optional)</span> : null}
                  </li>
                ))}
              </ul>
            ) : <p className="flex items-center gap-2 text-sm"><CircleCheck className="size-4 text-primary" aria-hidden /> Everything the site needs is in place.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Collections</CardTitle></CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              <li className="flex justify-between"><Link href="/admin/content/gallery" className="underline-offset-4 hover:underline">Gallery photos</Link><span>{o.galleryCount}</span></li>
              {COLLECTIONS.map((c) => <li key={c} className="flex justify-between"><Link href={`/admin/content/items/${c}`} className="underline-offset-4 hover:underline">{COLLECTION_LABEL[c]}</Link><span>{o.counts[c]} live</span></li>)}
              <li className="flex justify-between"><Link href="/admin/content/faqs" className="underline-offset-4 hover:underline">FAQs</Link><span>{o.faqCount} live</span></li>
            </ul>
            <p className="mt-4 text-xs text-muted-foreground">Homes and their photos are edited in <Link href="/admin/units" className="underline">Units</Link>; prices in <Link href="/admin/pricing" className="underline">Pricing</Link>; address, map, times and policies in <Link href="/admin/property" className="underline">Property</Link>.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
