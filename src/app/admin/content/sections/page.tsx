import Link from "next/link";
import { sectionPages } from "@/server/site/cms";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

// access: sectionPages (content.manage)
export default async function SectionsIndex() {
  const pages = await sectionPages.page();
  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle className="text-base">Extra sections on any page</CardTitle>
        <CardDescription>Add text, photos, a photo gallery, photo with text, or a button band below a page&apos;s own content. Pick a page.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {pages.map((p) => (
            <li key={p.key} className="flex items-center justify-between gap-3 py-2.5">
              <div>
                <Link href={`/admin/content/sections/${encodeURIComponent(p.key)}`} className="font-medium underline-offset-4 hover:underline">{p.name}</Link>
                <p className="text-xs text-muted-foreground">{p.path}</p>
              </div>
              <span className="text-sm text-muted-foreground">{p.sections ? `${p.sections} section${p.sections === 1 ? "" : "s"}` : "None"}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
