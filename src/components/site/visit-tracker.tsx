"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/** Counts a page view for the booking funnel (anonymous; respects Do Not Track). */
export function VisitTracker() {
  const path = usePathname();
  useEffect(() => {
    if (navigator.doNotTrack === "1") return;
    const q = new URLSearchParams(location.search);
    const body = JSON.stringify({ page: path, referrer: document.referrer || undefined, utm_source: q.get("utm_source") ?? undefined, utm_medium: q.get("utm_medium") ?? undefined, gclid: q.get("gclid") ?? undefined, fbclid: q.get("fbclid") ?? undefined });
    try {
      if (!navigator.sendBeacon?.("/api/track/visit", new Blob([body], { type: "application/json" }))) {
        fetch("/api/track/visit", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => {});
      }
    } catch { /* never get in the way */ }
  }, [path]);
  return null;
}
