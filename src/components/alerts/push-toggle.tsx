"use client";

import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";

const b64 = (s: string) => {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/** "Alerts on this phone": asks for notification permission and registers the PWA for push. */
export function PushToggle({ publicKey }: { publicKey: string | null }) {
  const [state, setState] = useState<"unknown" | "unsupported" | "off" | "on" | "denied" | "working">("unknown");
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!publicKey || !("serviceWorker" in navigator) || !("PushManager" in window)) { if (alive) setState("unsupported"); return; }
      if (Notification.permission === "denied") { if (alive) setState("denied"); return; }
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (alive) setState(sub ? "on" : "off");
    })().catch(() => alive && setState("unsupported"));
    return () => { alive = false; };
  }, [publicKey]);

  async function enable() {
    setState("working");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState(perm === "denied" ? "denied" : "off"); return; }
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publicKey!) });
      const r = await fetch("/api/staff/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
      setState(r.ok ? "on" : "off");
    } catch {
      setState("off");
    }
  }

  if (state === "unsupported" || state === "unknown") return null;
  if (state === "on") return <p className="flex items-center gap-2 text-sm text-muted-foreground"><BellRing className="size-4" aria-hidden /> Alerts are on for this phone.</p>;
  if (state === "denied") return <p className="text-sm text-muted-foreground">Notifications are blocked for this site. Allow them in the browser settings to get alerts on this phone.</p>;
  return <Button variant="outline" size="sm" onClick={enable} disabled={state === "working"}><BellRing aria-hidden /> Turn on alerts on this phone</Button>;
}
