import Link from "next/link";
import { cn } from "@/lib/utils";
import type { SiteItem, SiteSection } from "@/server/site/content";
import { Photo } from "../photo";

/** Where an experience or event opens: its own page when it has one, else its link, else the list. */
export function itemHref(list: "experiences" | "events", item: Pick<SiteItem, "slug" | "linkUrl">) {
  return item.slug ? `/${list}/${item.slug}` : item.linkUrl || `/${list}`;
}

const TONE = { light: "", dark: "bg-canopy text-ivory", brand: "bg-field text-ivory" } as const;

/** Paragraphs from the Owner's text (blank line = new paragraph). */
export function Paras({ text, className }: { text: string | null | undefined; className?: string }) {
  if (!text) return null;
  return <div className={cn("prose-site space-y-3", className)}>{text.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>;
}

/**
 * The blocks the Owner added to a page (Admin → Website → Page sections): text, a wide photo,
 * a gallery, photo beside text, or a call to action. Any number, in their order.
 */
export function PageSections({ sections, page }: { sections: SiteSection[]; page: string }) {
  const mine = sections.filter((x) => x.pageSlug === page);
  if (!mine.length) return null;
  return (
    <>
      {mine.map((x) => {
        const tone = TONE[(x.tone as keyof typeof TONE) ?? "light"] ?? "";
        const onDark = x.tone === "dark" || x.tone === "brand";
        const cta = x.ctaLabel && x.ctaHref ? (
          <Link href={x.ctaHref} className={cn("btn mt-8", onDark ? "btn-light" : "btn-main")}>{x.ctaLabel}</Link>
        ) : null;
        const heading = x.heading ? <h2 className="text-3xl leading-tight sm:text-4xl">{x.heading}</h2> : null;
        return (
          <section key={x.id} aria-label={x.heading ?? undefined} className={cn(tone)}>
            <div className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-20">
              {x.kind === "TEXT" || x.kind === "CTA" ? (
                <div className={cn("max-w-3xl", x.kind === "CTA" && "mx-auto text-center")}>
                  {heading}
                  <Paras text={x.body} className={cn("sub mt-4 text-lg", onDark ? "text-ivory/85" : "text-ink/80")} />
                  {cta}
                </div>
              ) : null}
              {x.kind === "IMAGE" ? (
                <figure>
                  {heading}
                  <Photo img={x.images[0]} seed={x.heading ?? "photo"} sizes="100vw" className={cn("aspect-[16/8] rounded-sm", heading && "mt-6")} />
                  {x.body ? <figcaption className={cn("mt-3", onDark ? "text-ivory/75" : "text-ink/70")}>{x.body}</figcaption> : null}
                  {cta}
                </figure>
              ) : null}
              {x.kind === "GALLERY" ? (
                <div>
                  {heading}
                  <Paras text={x.body} className={cn("sub mt-3 max-w-3xl", onDark ? "text-ivory/85" : "text-ink/80")} />
                  <ul className="mt-8 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                    {x.images.map((m, i) => (
                      <li key={i}><Photo img={m} seed={`${x.heading}-${i}`} sizes="(min-width: 1024px) 25vw, 50vw" className="aspect-square rounded-sm" /></li>
                    ))}
                  </ul>
                  {cta}
                </div>
              ) : null}
              {x.kind === "IMAGE_TEXT" ? (
                <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
                  <Photo img={x.images[0]} seed={x.heading ?? "photo"} sizes="(min-width: 1024px) 50vw, 100vw" className={cn("aspect-[4/3] rounded-sm", x.imageSide === "right" && "lg:order-2")} />
                  <div>
                    {heading}
                    <Paras text={x.body} className={cn("sub mt-4 text-lg", onDark ? "text-ivory/85" : "text-ink/80")} />
                    {cta}
                  </div>
                </div>
              ) : null}
            </div>
          </section>
        );
      })}
    </>
  );
}
