"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

export type LibraryPhoto = { id: string; url: string; alt: string; unit?: string | null };

/**
 * Picks photos from the property's library, in order. Submits each chosen id as a repeated
 * form value `name`. With `upload`, also offers a file input (`${name}Upload`) for new photos,
 * which the server adds to the library and appends to the selection.
 */
export function PhotoPicker({ name, library, value = [], max = 24, single, upload = true, label = "Photos" }: {
  name: string; library: LibraryPhoto[]; value?: string[]; max?: number; single?: boolean; upload?: boolean; label?: string;
}) {
  const [chosen, setChosen] = useState<string[]>(value.filter((id) => library.some((p) => p.id === id)));
  const [open, setOpen] = useState(false);
  const byId = new Map(library.map((p) => [p.id, p]));
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : single ? [id] : c.length >= max ? c : [...c, id]));
  const shift = (i: number, d: -1 | 1) => setChosen((c) => { const n = [...c]; const j = i + d; if (j < 0 || j >= n.length) return c; [n[i], n[j]] = [n[j], n[i]]; return n; });
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{label}</legend>
      {chosen.map((id) => <input key={id} type="hidden" name={name} value={id} />)}
      {chosen.length ? (
        <ol className="flex flex-wrap gap-2" aria-label="Chosen photos, in order">
          {chosen.map((id, i) => {
            const p = byId.get(id)!;
            return (
              <li key={id} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnail */}
                <img src={p.url} alt={p.alt} className="size-20 rounded object-cover" />
                <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/60 text-xs text-white">
                  {!single ? <button type="button" className="px-1.5 py-0.5 disabled:opacity-30" onClick={() => shift(i, -1)} disabled={i === 0} aria-label={`Move photo ${i + 1} earlier`}>‹</button> : <span />}
                  <button type="button" className="px-1.5 py-0.5" onClick={() => toggle(id)} aria-label={`Remove photo ${i + 1}`}>✕</button>
                  {!single ? <button type="button" className="px-1.5 py-0.5 disabled:opacity-30" onClick={() => shift(i, 1)} disabled={i === chosen.length - 1} aria-label={`Move photo ${i + 1} later`}>›</button> : <span />}
                </div>
              </li>
            );
          })}
        </ol>
      ) : <p className="text-xs text-muted-foreground">No photos chosen.</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="rounded-md border px-3 py-1.5 text-sm hover:bg-muted" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? "Close library" : library.length ? `Choose from library (${library.length})` : "Library is empty"}
        </button>
        {upload ? (
          <label className="text-sm">
            <span className="mr-2 text-muted-foreground">or upload new</span>
            <input type="file" name={`${name}Upload`} accept="image/jpeg,image/png,image/webp" multiple={!single} className="text-sm" />
          </label>
        ) : null}
      </div>
      {open ? (
        <ul className="grid max-h-80 grid-cols-4 gap-2 overflow-y-auto rounded-md border p-2 sm:grid-cols-6">
          {library.map((p) => {
            const on = chosen.includes(p.id);
            return (
              <li key={p.id}>
                <button type="button" onClick={() => toggle(p.id)} aria-pressed={on} title={p.alt}
                  className={cn("relative block w-full overflow-hidden rounded outline-offset-2", on ? "ring-2 ring-primary" : "opacity-80 hover:opacity-100")}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnail */}
                  <img src={p.url} alt={p.alt} className="aspect-square w-full object-cover" loading="lazy" />
                  {on ? <span className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-primary text-[10px] text-primary-foreground">{chosen.indexOf(p.id) + 1}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </fieldset>
  );
}
