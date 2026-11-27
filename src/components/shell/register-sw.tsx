"use client";

import { useEffect } from "react";

/** Registers the staff service worker (offline shell). The offline queue arrives in R1 step 4. */
export function RegisterServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js", { scope: "/staff" }).catch(() => {});
    }
  }, []);
  return null;
}
