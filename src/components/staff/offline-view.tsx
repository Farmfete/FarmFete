"use client";

import { useMemo, useSyncExternalStore } from "react";
import { DIET_WORD, MEAL_WORD, pick, t, type Lang } from "@/lib/i18n/staff";
import { OFFLINE_KEY } from "./offline";

type Card = { code: string; name: string; phone: string | null; units: string[]; adults: number; children: number[]; pets: number; eta: string | null; occasion: string | null; requests: string | null; setUp: string[]; collectPaise: number | null; checkIn: string; checkOut: string; status: string };
type Snapshot = {
  savedAt: string; today: string;
  guests: { arrivals: Card[]; inHouse: Card[]; overdue: Card[] } | null;
  tasks: { id: string; title: string; dueAt: string; unit: { name: string } | null }[];
  prep: { date: string; meals: { meal: string; time: string; adults: number; children: number; diets: Record<string, number>; allergies: { code: string | null; text: string }[] }[] }[] | null;
  alerts: { id: string; subject: string | null; preview: string | null }[];
  sops: { key: string; titleEn: string; titleHi: string; stepsEn: string[]; stepsHi: string[]; call: { label: string; labelHi: string; phone: string | null; name: string | null }[] }[];
};

const rupees = (p: number) => `₹${Math.round(p / 100).toLocaleString("en-IN")}`;

const subscribe = (cb: () => void) => { window.addEventListener("storage", cb); return () => window.removeEventListener("storage", cb); };

/** Read-only view of what the phone saved: works with no signal. */
export function OfflineView() {
  const raw = useSyncExternalStore(subscribe, () => { try { return localStorage.getItem(OFFLINE_KEY) ?? ""; } catch { return ""; } }, () => null);
  const lang: Lang = useSyncExternalStore(subscribe, () => (document.cookie.includes("ff_lang=en") ? "en" : "hi"), () => "hi");
  const s = useMemo<Snapshot | null | undefined>(() => { if (raw === null) return undefined; try { return raw ? JSON.parse(raw) : null; } catch { return null; } }, [raw]);
  const w = t(lang);
  if (s === undefined) return null;
  if (!s) return <p className="rounded-xl border-2 border-dashed p-5 text-center">{w("app.none")}</p>;
  const guests = s.guests ? [...s.guests.overdue, ...s.guests.arrivals, ...s.guests.inHouse] : [];
  return (
    <div className="space-y-5">
      <p className="rounded-xl bg-amber-100 p-3 font-semibold text-amber-950">{w("app.offline")} · {w("app.savedAt")} {new Date(s.savedAt).toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", day: "numeric", month: "short" })}</p>
      <button type="button" onClick={() => location.reload()} className="min-h-12 w-full rounded-xl border-2 font-semibold">↻</button>
      {guests.length ? (
        <section className="space-y-2">
          <h2 className="text-lg font-bold">{w("ct.title")}</h2>
          {guests.map((g) => (
            <div key={g.code} className="space-y-1 rounded-2xl border-2 bg-card p-3">
              <p className="text-lg font-bold">{g.name} <span className="text-sm font-normal text-muted-foreground">{g.code}</span></p>
              <p>{g.units.join(", ")} · {g.adults} {w("ct.adults")}{g.children.length ? `, ${g.children.length} ${w("ct.children")}` : ""}{g.pets ? `, ${g.pets} ${w("ct.pets")}` : ""}</p>
              {g.eta ? <p>{w("ct.eta")}: {g.eta}</p> : null}
              {g.occasion ? <p>🎉 {g.occasion}</p> : null}
              {g.requests ? <p>{g.requests}</p> : null}
              {g.setUp.length ? <p>{w("ct.setUp")}: {g.setUp.join(", ")}</p> : null}
              {g.collectPaise ? <p className="text-xl font-bold text-amber-800">{w("ct.collect")}: {rupees(g.collectPaise)}</p> : null}
              {g.phone ? <a href={`tel:${g.phone}`} className="block min-h-12 rounded-xl border-2 px-3 py-3 text-center font-semibold">📞 {w("ct.call")}</a> : null}
            </div>
          ))}
        </section>
      ) : null}
      {s.prep?.map((p) => (
        <section key={p.date} className="space-y-2">
          <h2 className="text-lg font-bold">{w("kt.prep")} · {p.date}</h2>
          {p.meals.map((m) => (
            <div key={m.meal} className="rounded-2xl border-2 bg-card p-3">
              <p className="text-lg font-bold">{pick(lang, MEAL_WORD[m.meal])} · {m.time} · {m.adults + m.children}</p>
              <p>{Object.entries(m.diets).map(([k, n]) => `${pick(lang, DIET_WORD[k], k)} ${n}`).join(" · ")}</p>
              {m.allergies.map((a, i) => <p key={i} className="font-semibold text-destructive">⚠ {a.text}</p>)}
            </div>
          ))}
        </section>
      ))}
      {s.tasks.length ? (
        <section className="space-y-2">
          <h2 className="text-lg font-bold">{w("tk.title")}</h2>
          <ul className="space-y-1">{s.tasks.map((x) => <li key={x.id} className="rounded-xl border-2 bg-card p-3">{x.title}{x.unit ? ` · ${x.unit.name}` : ""}</li>)}</ul>
        </section>
      ) : null}
      {s.alerts.length ? (
        <section className="space-y-2">
          <h2 className="text-lg font-bold">{w("kt.alerts")}</h2>
          {s.alerts.map((a) => <div key={a.id} className="rounded-xl border-2 bg-card p-3"><p className="font-semibold">{a.subject}</p>{a.preview ? <p className="whitespace-pre-line text-sm">{a.preview}</p> : null}</div>)}
        </section>
      ) : null}
      <section className="space-y-2">
        <h2 className="text-lg font-bold">{w("app.help")}</h2>
        {s.sops.map((x) => (
          <details key={x.key} className="rounded-xl border-2 bg-card p-3">
            <summary className="min-h-10 cursor-pointer text-lg font-semibold">{lang === "hi" ? x.titleHi : x.titleEn}</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-6">{(lang === "hi" ? x.stepsHi : x.stepsEn).map((st, i) => <li key={i}>{st}</li>)}</ol>
            {x.call.filter((c) => c.phone).map((c, i) => <a key={i} href={`tel:${c.phone}`} className="mt-2 block min-h-12 rounded-xl border-2 px-3 py-3 font-semibold">📞 {lang === "hi" ? c.labelHi : c.label} {c.phone}</a>)}
          </details>
        ))}
      </section>
    </div>
  );
}
