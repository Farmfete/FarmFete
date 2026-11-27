"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LogOut, WifiOff } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { setLangAction } from "@/app/actions/staff";

export const OFFLINE_KEY = "ff-offline-v1";

/**
 * Keeps today's work on the phone: fetched when the app opens and every 10 minutes while
 * online. Stored only for this signed-in person and wiped on sign-out.
 */
export function OfflineSync({ offlineLabel }: { offlineLabel: string }) {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const save = async () => {
      if (!navigator.onLine) return;
      try {
        const r = await fetch("/api/staff/offline", { cache: "no-store" });
        if (r.status === 401 || r.status === 403) { localStorage.removeItem(OFFLINE_KEY); return; }
        if (r.ok) localStorage.setItem(OFFLINE_KEY, await r.text());
      } catch { /* weak signal: keep the last copy */ }
    };
    const status = () => setOnline(navigator.onLine);
    status();
    save();
    const timer = setInterval(save, 10 * 60_000);
    window.addEventListener("online", save);
    window.addEventListener("online", status);
    window.addEventListener("offline", status);
    return () => { clearInterval(timer); window.removeEventListener("online", save); window.removeEventListener("online", status); window.removeEventListener("offline", status); };
  }, []);
  if (online) return null;
  return (
    <a href="/staff/offline" className="flex items-center justify-center gap-2 bg-amber-500 px-3 py-2 text-sm font-semibold text-black">
      <WifiOff className="size-4" aria-hidden /> {offlineLabel}
    </a>
  );
}

export function LangToggle({ lang, label }: { lang: "en" | "hi"; label: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <button
      type="button" disabled={busy} aria-label={lang === "hi" ? "Switch to English" : "हिंदी में देखें"}
      onClick={() => start(async () => { await setLangAction(lang === "hi" ? "en" : "hi"); router.refresh(); })}
      className="min-h-9 rounded-full border-2 px-3 text-sm font-semibold"
    >
      {label}
    </button>
  );
}

export function StaffSignOut() {
  return (
    <form action={signOut} onSubmit={() => { try { localStorage.removeItem(OFFLINE_KEY); } catch { /* private mode */ } }}>
      <button type="submit" aria-label="Sign out" className="grid size-9 place-items-center rounded-md hover:bg-muted"><LogOut className="size-5" aria-hidden /></button>
    </form>
  );
}
