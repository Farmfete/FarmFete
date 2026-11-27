import Link from "next/link";
import { notFound } from "next/navigation";
import { photoLibrary, sectionList, sectionPages } from "@/server/site/cms";
import { ActionButton, ActionForm } from "@/components/forms/form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Reorder } from "../../reorder";
import { deleteSectionAction, moveSectionAction, sectionAction } from "../../cms-actions";
import { SectionFields } from "./fields";

const KIND_NAME = { TEXT: "Text", IMAGE: "Photo", GALLERY: "Photo gallery", IMAGE_TEXT: "Photo with text", CTA: "Button band" } as const;

// access: sectionPages, sectionList, photoLibrary (content.manage)
export default async function PageSectionsEditor({ params }: { params: Promise<{ page: string }> }) {
  const key = decodeURIComponent((await params).page);
  const pages = await sectionPages.page();
  const page = pages.find((p) => p.key === key);
  if (!page) notFound();
  const sections = await sectionList.page(key);
  const library = await photoLibrary.page();
  return (
    <div className="max-w-4xl space-y-6">
      <p className="text-sm"><Link href="/admin/content/sections" className="underline">All pages</Link> / <span className="font-medium">{page.name}</span> · <a href={page.path} target="_blank" rel="noreferrer" className="underline">View page</a></p>
      <ul className="space-y-3">
        {sections.map((s, i) => (
          <li key={s.id}>
            <details className="rounded-lg border bg-card">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 p-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnail */}
                {s.images[0] ? <img src={s.images[0].url} alt="" className="size-12 rounded object-cover" /> : <span className="grid size-12 place-items-center rounded bg-muted text-[10px] text-muted-foreground">{KIND_NAME[s.kind]}</span>}
                <span className="flex-1"><span className="font-medium">{s.heading ?? KIND_NAME[s.kind]}</span> <span className="text-xs text-muted-foreground">{KIND_NAME[s.kind]}{s.images.length > 1 ? `, ${s.images.length} photos` : ""}</span></span>
                {!s.isPublished ? <Badge variant="secondary">Hidden</Badge> : null}
                <Reorder label={s.heading ?? KIND_NAME[s.kind]} first={i === 0} last={i === sections.length - 1} up={moveSectionAction.bind(null, s.id, "up")} down={moveSectionAction.bind(null, s.id, "down")} />
              </summary>
              <div className="space-y-3 border-t p-4">
                <ActionForm action={sectionAction.bind(null, key, s.id)} encType="multipart/form-data">
                  <SectionFields library={library} section={{ ...s, mediaIds: s.images.map((m) => m.id) }} />
                </ActionForm>
                <ActionButton action={deleteSectionAction.bind(null, s.id)} label="Delete section" danger confirm="Delete this section? Its photos stay in the library." />
              </div>
            </details>
          </li>
        ))}
        {sections.length === 0 ? <li className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">No extra sections on this page yet.</li> : null}
      </ul>
      <Card>
        <CardHeader><CardTitle className="text-base">Add a section</CardTitle><CardDescription>It goes at the end of the page; move it with the arrows.</CardDescription></CardHeader>
        <CardContent>
          <ActionForm action={sectionAction.bind(null, key, null)} encType="multipart/form-data" submitLabel="Add section" resetOnSuccess>
            <SectionFields library={library} />
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
