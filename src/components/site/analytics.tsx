"use client";

import Script from "next/script";
import { useEffect, useSyncExternalStore } from "react";

const KEY = "ff_consent";
type Consent = "yes" | "no" | null;
const listeners = new Set<() => void>();
const consentStore = {
  get: (): Consent => { try { return (localStorage.getItem(KEY) as Consent) ?? null; } catch { return null; } },
  set: (v: "yes" | "no") => { try { localStorage.setItem(KEY, v); } catch { /* private mode */ } listeners.forEach((l) => l()); },
  subscribe: (l: () => void) => { listeners.add(l); return () => listeners.delete(l); },
};

/**
 * GA4 and Meta Pixel load only after the visitor says yes (DPDP: consent before tracking).
 * The choice is remembered in localStorage; "No thanks" means nothing third-party ever loads.
 */
export function Analytics({ ga4, pixel }: { ga4: string | null; pixel: string | null }) {
  // On the server (and the first client render) consent is "unknown": no scripts, no banner.
  const consent = useSyncExternalStore(consentStore.subscribe, consentStore.get, () => "unknown" as const);
  if (!ga4 && !pixel) return null;
  const choose = (v: "yes" | "no") => consentStore.set(v);
  return (
    <>
      {consent === "yes" && ga4 ? (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${ga4}`} strategy="afterInteractive" />
          <Script id="ga4" strategy="afterInteractive">{`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}window.gtag=gtag;gtag('js',new Date());gtag('config','${ga4}');`}</Script>
        </>
      ) : null}
      {consent === "yes" && pixel ? (
        <Script id="meta-pixel" strategy="afterInteractive">{`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${pixel}');fbq('track','PageView');`}</Script>
      ) : null}
      {consent === null ? (
        <div role="dialog" aria-label="Analytics cookies" className="fixed inset-x-3 bottom-24 z-50 mx-auto max-w-md rounded-xl bg-ink p-4 text-sm text-ivory shadow-2xl lg:bottom-6 lg:left-6 lg:right-auto">
          <p>We&apos;d like to use Google Analytics and Meta Pixel to see which pages help people plan a stay. Nothing is shared until you say yes.</p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => choose("yes")} className="btn btn-light px-4 py-2">Allow</button>
            <button type="button" onClick={() => choose("no")} className="rounded-full px-4 py-2 text-ivory/80 hover:text-ivory">No thanks</button>
          </div>
        </div>
      ) : null}
    </>
  );
}

/** Fires one analytics event when the page mounts (view_item on a home's page, purchase once). */
export function TrackOnMount({ event, params, onceKey }: { event: Parameters<typeof import("@/lib/analytics").track>[0]; params: Parameters<typeof import("@/lib/analytics").track>[1]; onceKey?: string }) {
  useEffect(() => {
    if (onceKey) {
      try {
        if (localStorage.getItem(onceKey)) return;
        localStorage.setItem(onceKey, "1");
      } catch { /* fine */ }
    }
    // wait a tick so gtag/fbq (loaded afterInteractive) are there on first page view
    const t = setTimeout(() => import("@/lib/analytics").then((m) => m.track(event, params)), 800);
    return () => clearTimeout(t);
  }, [event, params, onceKey]);
  return null;
}
