"use client";

import { useEffect } from "react";

/** Tells the Query Directory when someone taps any WhatsApp link on the site (no personal data). */
export function WhatsAppTracker() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href^='https://wa.me/']");
      if (!a) return;
      const body = JSON.stringify({ page: location.pathname });
      try {
        if (!navigator.sendBeacon?.("/api/track/whatsapp", new Blob([body], { type: "application/json" }))) {
          fetch("/api/track/whatsapp", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => {});
        }
      } catch { /* never block the link */ }
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, []);
  return null;
}
