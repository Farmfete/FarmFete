"use client";

import { useState } from "react";
import { Camera, Star, X } from "lucide-react";
import type { ThankYou } from "@/server/reviews/core";
import { cn } from "@/lib/utils";

const PLATFORM = { GOOGLE: "Review us on Google", AIRBNB: "Review us on Airbnb", BOOKING_COM: "Review us on Booking.com" } as const;
const WORDS = ["", "Poor", "Below par", "Okay", "Good", "Wonderful"];

function Stars({ value, onChange, size, label }: { value: number; onChange: (n: number) => void; size: "lg" | "sm"; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of 5`}
          onClick={() => onChange(n)}
          className={cn("rounded-md p-0.5 focus-visible:outline-3 focus-visible:outline-marigold", size === "lg" ? "p-1" : "")}
        >
          <Star aria-hidden className={cn(size === "lg" ? "size-11" : "size-7", n <= value ? "fill-marigold text-marigold" : "text-ink/30")} />
        </button>
      ))}
    </div>
  );
}

export function ThankYouPanel({ firstName, thankYou, again, low }: { firstName: string; thankYou: ThankYou; again?: boolean; low?: boolean }) {
  return (
    <section aria-live="polite">
      <h1 className="font-display text-3xl leading-tight sm:text-4xl">Thank you, {firstName}</h1>
      <p className="mt-3 text-lg text-ink/80">
        {again ? "We've got your review for this stay." : low ? "We're sorry the stay fell short. Our manager has your review now and will get in touch to put it right." : "Your review means a lot to the whole team."}
      </p>
      {thankYou.links.length ? (
        <>
          <p className="mt-8 text-ink/80">It helps other families find us if you share your review where you booked, too.</p>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {thankYou.links.map((l) => (
              <a key={l.platform} href={l.url} target="_blank" rel="noopener noreferrer" className="rounded-full bg-field px-6 py-3 text-center font-medium text-ivory hover:bg-canopy">{PLATFORM[l.platform]}</a>
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}

export function GuestReviewForm({ token, suggestedName, categories, intro }: { token: string; suggestedName: string; categories: { key: string; label: string }[]; intro: React.ReactNode }) {
  const [rating, setRating] = useState(0);
  const [cats, setCats] = useState<Record<string, number>>({});
  const [nps, setNps] = useState<number | null>(null);
  const [body, setBody] = useState("");
  const [name, setName] = useState(suggestedName);
  const [consent, setConsent] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<ThankYou | null>(null);

  if (done) return <ThankYouPanel firstName={suggestedName.split(" ")[0]} thankYou={done} low={!done.high && rating <= 3} />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!rating) return setError("Choose an overall rating first.");
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("data", JSON.stringify({ rating, categories: cats, nps: nps ?? undefined, body, displayName: name, publicationConsent: consent }));
    for (const p of photos) form.append("photos", p);
    try {
      const res = await fetch(`/api/review/${encodeURIComponent(token)}`, { method: "POST", body: form });
      const j = (await res.json().catch(() => ({}))) as { error?: string; thankYou?: ThankYou };
      if (!res.ok || !j.thankYou) return setError(j.error ?? "That didn't go through. Please try again.");
      window.scrollTo({ top: 0 });
      setDone(j.thankYou);
    } catch {
      setError("No connection. Your answers are still here; try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    {intro}
    <form onSubmit={submit} className="mt-8 space-y-9">
      <fieldset>
        <legend className="text-lg font-medium">Overall</legend>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <Stars value={rating} onChange={setRating} size="lg" label="Overall rating" />
          <span className="text-ink/70" aria-live="polite">{WORDS[rating]}</span>
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-lg font-medium">A little more detail <span className="font-normal text-ink/60">(optional)</span></legend>
        <div className="mt-3 divide-y divide-ink/10 rounded-xl border border-ink/15 bg-white/60">
          {categories.map((c) => (
            <div key={c.key} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <span>{c.label}</span>
              <Stars value={cats[c.key] ?? 0} onChange={(n) => setCats((x) => ({ ...x, [c.key]: n }))} size="sm" label={c.label} />
            </div>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-lg font-medium">How likely are you to recommend us to a friend?</legend>
        <div role="radiogroup" aria-label="0 is not at all likely, 10 is extremely likely" className="mt-3 grid grid-cols-6 gap-1.5 sm:grid-cols-11">
          {Array.from({ length: 11 }, (_, n) => (
            <button
              key={n} type="button" role="radio" aria-checked={nps === n} onClick={() => setNps(n)}
              className={cn("h-11 rounded-lg border text-base tabular-nums", nps === n ? "border-field bg-field text-ivory" : "border-ink/20 bg-white/60 hover:border-field")}
            >{n}</button>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-sm text-ink/60"><span>Not likely</span><span>Very likely</span></div>
      </fieldset>

      <label className="block">
        <span className="text-lg font-medium">Tell us about it</span>
        <textarea rows={5} value={body} onChange={(e) => setBody(e.target.value)} maxLength={3000} placeholder="What did you enjoy? What could we do better?" className="mt-2 w-full rounded-xl border border-ink/20 bg-white/70 px-4 py-3 text-base" />
      </label>

      <div>
        <span className="text-lg font-medium">Photos <span className="font-normal text-ink/60">(up to 6)</span></span>
        <div className="mt-2 flex flex-wrap gap-2">
          {photos.map((p, i) => (
            <span key={i} className="flex items-center gap-1 rounded-full bg-haze px-3 py-1.5 text-sm">
              {p.name.slice(0, 18)}
              <button type="button" aria-label={`Remove ${p.name}`} onClick={() => setPhotos((x) => x.filter((_, j) => j !== i))}><X className="size-4" aria-hidden /></button>
            </span>
          ))}
          {photos.length < 6 ? (
            <label className="flex cursor-pointer items-center gap-2 rounded-full border border-dashed border-ink/30 px-4 py-1.5 text-sm hover:border-field">
              <Camera className="size-4" aria-hidden /> Add photos
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" onChange={(e) => { setPhotos((x) => [...x, ...Array.from(e.target.files ?? [])].slice(0, 6)); e.target.value = ""; }} />
            </label>
          ) : null}
        </div>
      </div>

      <div className="space-y-4">
        <label className="block">
          <span className="font-medium">Name to show with your review</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className="mt-1 block h-11 w-full max-w-xs rounded-lg border border-ink/20 bg-white/70 px-3" />
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 size-5 accent-field" />
          <span>FarmFete may show this review and its photos on its website, with the name above.</span>
        </label>
      </div>

      {error ? <p role="alert" className="rounded-lg bg-marigold/25 p-3">{error}</p> : null}
      <button type="submit" disabled={busy} className="w-full rounded-full bg-field px-6 py-4 text-lg font-medium text-ivory hover:bg-canopy disabled:opacity-60 sm:w-auto">
        {busy ? "Sending…" : "Send review"}
      </button>
    </form>
    </>
  );
}
