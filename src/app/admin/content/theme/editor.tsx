"use client";

import { useState } from "react";
import { ActionForm } from "@/components/forms/form";
import { COLOUR_ROLES, CONTRAST_PAIRS, FONTS, contrast, themeVars, type ColourRole, type FontKey, type Theme } from "@/lib/content/theme";
import { themeAction } from "../cms-actions";

const fontOptions = Object.entries(FONTS) as [FontKey, (typeof FONTS)[FontKey]][];

export function ThemeEditor({ initial, presets }: { initial: Theme; presets: Record<string, Theme> }) {
  const [t, setT] = useState<Theme>(initial);
  const setColour = (k: ColourRole, v: string) => setT((x) => ({ ...x, colours: { ...x.colours, [k]: v } }));
  const warnings = CONTRAST_PAIRS.map(([fg, bg, what]) => ({ what, ratio: contrast(t.colours[fg], t.colours[bg]) })).filter((w) => w.ratio < 4.5);
  const valid = (v: string) => /^#[0-9a-fA-F]{6}$/.test(v);
  const allValid = Object.values(t.colours).every(valid);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <ActionForm action={themeAction} submitLabel="Save theme" className="space-y-6">
        <section className="space-y-2">
          <h2 className="font-medium">Start from a preset</h2>
          <div className="flex flex-wrap gap-2">
            {Object.entries(presets).map(([key, p]) => (
              <button key={key} type="button" onClick={() => setT(p)} className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-muted">
                <span className="flex">{[p.colours.brand, p.colours.background, p.colours.accent].map((c) => <span key={c} className="size-4 border" style={{ background: c }} />)}</span>
                {p.name}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Picking a preset only changes this form. Nothing changes on the website until you save.</p>
        </section>

        <label className="block space-y-1 text-sm">
          <span className="font-medium">Theme name</span>
          <input name="name" value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2" maxLength={40} />
        </label>

        <section className="space-y-2">
          <h2 className="font-medium">Colours</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {(Object.keys(COLOUR_ROLES) as ColourRole[]).map((k) => (
              <label key={k} className="flex items-center gap-3 text-sm">
                <input type="color" value={valid(t.colours[k]) ? t.colours[k] : "#000000"} onChange={(e) => setColour(k, e.target.value)} className="h-9 w-12 cursor-pointer rounded border" aria-label={COLOUR_ROLES[k]} />
                <input name={`c_${k}`} value={t.colours[k]} onChange={(e) => setColour(k, e.target.value.trim())} className={`w-24 rounded-md border bg-background px-2 py-1 font-mono text-xs ${valid(t.colours[k]) ? "" : "border-destructive"}`} aria-label={`${COLOUR_ROLES[k]} (hex)`} />
                <span className="flex-1 text-xs text-muted-foreground">{COLOUR_ROLES[k]}</span>
              </label>
            ))}
          </div>
          {warnings.length ? (
            <div role="status" className="rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-medium">Some text may be hard to read</p>
              <ul className="mt-1 list-disc pl-5">{warnings.map((w) => <li key={w.what}>{w.what}: contrast {w.ratio}:1 (aim for 4.5:1 or more)</li>)}</ul>
            </div>
          ) : allValid ? <p className="text-xs text-muted-foreground">All text and button colours are easy to read.</p> : null}
        </section>

        <section className="space-y-2">
          <h2 className="font-medium">Fonts</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {([["fontHeading", "heading", "Headings"], ["fontSubtext", "subtext", "Subtext (intros, captions)"], ["fontBody", "body", "Body text"]] as const).map(([name, key, label]) => (
              <label key={name} className="space-y-1 text-sm">
                <span className="font-medium">{label}</span>
                <select name={name} value={t.fonts[key]} onChange={(e) => setT({ ...t, fonts: { ...t.fonts, [key]: e.target.value as FontKey } })} className="w-full rounded-md border bg-background px-2 py-2">
                  <optgroup label="Serif">{fontOptions.filter(([, f]) => f.kind === "serif").map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}</optgroup>
                  <optgroup label="Sans serif">{fontOptions.filter(([, f]) => f.kind === "sans").map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}</optgroup>
                </select>
              </label>
            ))}
          </div>
        </section>

        <section className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Button corners</span>
            <select name="corners" value={t.corners} onChange={(e) => setT({ ...t, corners: e.target.value as Theme["corners"] })} className="w-full rounded-md border bg-background px-2 py-2">
              <option value="square">Square</option><option value="soft">Slightly rounded</option><option value="round">Pill (fully rounded)</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Headings</span>
            <select name="headingCase" value={t.headingCase} onChange={(e) => setT({ ...t, headingCase: e.target.value as Theme["headingCase"] })} className="w-full rounded-md border bg-background px-2 py-2">
              <option value="as-written">As written</option><option value="uppercase">CAPITALS</option>
            </select>
          </label>
        </section>
      </ActionForm>

      <aside aria-label="Preview" className="lg:sticky lg:top-4 lg:self-start">
        <p className="mb-2 text-sm font-medium">Preview</p>
        {allValid ? <Preview t={t} /> : <p className="text-sm text-destructive">Fix the colour codes to see the preview.</p>}
      </aside>
    </div>
  );
}

function Preview({ t }: { t: Theme }) {
  return (
    <div className="site overflow-hidden rounded-lg border" style={themeVars(t) as React.CSSProperties}>
      <div className="bg-field px-5 py-6 text-on-field">
        <p className="sub text-xs opacity-80">FarmFete · Karjat</p>
        <h3 className="mt-1 text-2xl">A farm of your own</h3>
        <p className="sub mt-2 text-sm opacity-90">Two villas, a pool and open fields, an hour and a half from Mumbai.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <span className="btn btn-light">Check dates</span>
        </div>
      </div>
      <div className="space-y-3 bg-ivory px-5 py-5 text-ink">
        <h4 className="text-lg">The homes</h4>
        <p className="text-sm">Body text looks like this. Guests read it on their phones, so it should be easy on the eye.</p>
        <div className="flex flex-wrap gap-2">
          <span className="btn btn-main">Book now</span>
          <span className="btn btn-outline">See the homes</span>
        </div>
        <p className="text-xs"><span className="text-marigold">★★★★★</span> <span className="sub">4.9 from 120 stays</span></p>
      </div>
      <div className="bg-canopy px-5 py-3 text-xs text-on-field">Footer</div>
    </div>
  );
}
