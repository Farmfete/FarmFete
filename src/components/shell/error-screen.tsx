"use client";

import { useEffect } from "react";

/**
 * Shown when a page fails to load: says what to do, offers a retry, never a blank crash.
 * A server error carries a digest and can be retried in place. Without one, the failure was in
 * the browser (often the page data request itself, e.g. an expired staging login), so retrying
 * reloads the whole page.
 */
export function ErrorScreen({ error, reset, home, homeLabel = "Go back", hindi = false }: { error: Error & { digest?: string }; reset: () => void; home: string; homeLabel?: string; hindi?: boolean }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div role="alert" className="mx-auto max-w-md space-y-4 p-6 text-center">
      <h1 className="text-xl font-semibold">{hindi ? "यह पेज अभी नहीं खुला" : "This page didn't load"}</h1>
      <p className="text-muted-foreground">
        {hindi ? "कुछ गड़बड़ हुई। जो आपने सेव किया था वह सुरक्षित है। फिर से कोशिश करें; बार-बार हो तो मैनेजर को बताएँ।" : "Something went wrong on our side. Anything you saved before is safe. Try again; if it keeps happening, tell the manager."}
        {error.digest ? <><br /><span className="text-xs">{hindi ? "संदर्भ" : "Reference"}: {error.digest}</span></> : null}
      </p>
      <div className="flex justify-center gap-3">
        <button type="button" onClick={() => (error.digest ? reset() : window.location.reload())} className="min-h-12 rounded-xl bg-primary px-5 font-semibold text-primary-foreground">{hindi ? "फिर से कोशिश करें" : "Try again"}</button>
        <a href={home} className="inline-flex min-h-12 items-center rounded-xl border-2 px-5 font-semibold">{homeLabel}</a>
      </div>
    </div>
  );
}
