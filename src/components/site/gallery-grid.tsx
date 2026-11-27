"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { Img } from "@/server/site/content";

/** Filter by place and season without reloading; the page itself stays static. */
export function GalleryGrid({ images, areas, seasons }: { images: Img[]; areas: string[]; seasons: string[] }) {
  const [area, setArea] = useState<string | null>(null);
  const [season, setSeason] = useState<string | null>(null);
  const shown = images.filter((i) => (!area || i.area === area) && (!season || i.season === season));
  const chip = (active: boolean) => cn("rounded-full border px-4 py-1.5 text-sm", active ? "border-field bg-field text-ivory" : "border-ink/20 hover:border-ink/50");
  return (
    <>
      <div className="flex flex-wrap gap-x-8 gap-y-3">
        <div role="group" aria-label="Filter by place" className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={!area} onClick={() => setArea(null)} className={chip(!area)}>Everywhere</button>
          {areas.map((a) => <button key={a} type="button" aria-pressed={area === a} onClick={() => setArea(area === a ? null : a)} className={chip(area === a)}>{a}</button>)}
        </div>
        {seasons.length ? (
          <div role="group" aria-label="Filter by season" className="flex flex-wrap gap-2">
            {seasons.map((s) => <button key={s} type="button" aria-pressed={season === s} onClick={() => setSeason(season === s ? null : s)} className={chip(season === s)}>{s}</button>)}
          </div>
        ) : null}
      </div>
      <p className="mt-4 text-sm text-ink/75" aria-live="polite">{shown.length} photo{shown.length === 1 ? "" : "s"}</p>
      <ul className="mt-6 columns-1 gap-3 sm:columns-2 lg:columns-3">
        {shown.map((img) => (
          <li key={img.url} className="mb-3 break-inside-avoid">
            <figure>
              <div className="relative overflow-hidden rounded-sm bg-haze" style={{ aspectRatio: img.width && img.height ? `${img.width}/${img.height}` : "4/3" }}>
                <Image src={img.url} alt={img.alt} fill sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" className="object-cover" />
              </div>
              {img.caption ? <figcaption className="mt-1.5 text-sm text-ink/70">{img.caption}</figcaption> : null}
            </figure>
          </li>
        ))}
      </ul>
    </>
  );
}
