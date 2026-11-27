"use client";

import Link from "next/link";
import { CONSENT_TEXT } from "@/lib/privacy";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";

type Props = {
  kind: "stay" | "event" | "general";
  eventTypes?: string[];
  defaults?: { checkIn?: string; checkOut?: string; adults?: number; children?: number; interest?: string };
  submitLabel?: string;
  analyticsValuePaise?: number;
  tone?: "light" | "dark";
};

/** Sends to /api/enquiry → the Query Directory, with the visitor's campaign source attached server-side. */
export function EnquiryForm({ kind, eventTypes, defaults, submitLabel = "Send", analyticsValuePaise, tone = "light" }: Props) {
  const path = usePathname();
  const [state, setState] = useState<{ status: "idle" | "sending" | "sent" | "error"; message?: string; ref?: string; fields?: Record<string, string> }>({ status: "idle" });
  const dark = tone === "dark";
  const input = cn("w-full rounded-md border px-3 py-2.5 text-base outline-none focus:border-marigold", dark ? "border-ivory/25 bg-ivory/5 text-ivory placeholder:text-ivory/55" : "border-ink/20 bg-white/70 text-ink placeholder:text-ink/55");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState({ status: "sending" });
    const body = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const r = await fetch("/api/enquiry", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, kind, page: path }) });
      const j = await r.json();
      if (!r.ok) { setState({ status: "error", message: j.error, fields: j.fieldErrors }); return; }
      setState({ status: "sent", ref: j.reference });
      track("generate_lead", { currency: "INR", value: analyticsValuePaise ? Math.round(analyticsValuePaise / 100) : undefined, lead_type: kind });
    } catch {
      setState({ status: "error", message: "Couldn't send. Check your connection, or message us on WhatsApp." });
    }
  }

  if (state.status === "sent") {
    return (
      <div role="status" className={cn("rounded-lg p-6", dark ? "bg-ivory/10" : "bg-haze/40")}>
        <p className="font-display text-2xl">Thank you. We have your request.</p>
        <p className="mt-2 opacity-80">We&apos;ll get back to you on the phone number you gave. Your reference is {state.ref}.</p>
      </div>
    );
  }
  const err = (k: string) => state.fields?.[k] ? <span className="mt-1 block text-sm text-[#b3261e]" id={`${k}-err`}>{state.fields[k]}</span> : null;
  const label = "mb-1.5 block text-sm font-medium";
  return (
    <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
      <label className="sm:col-span-1"><span className={label}>Your name</span><input name="name" required autoComplete="name" className={input} aria-describedby="name-err" />{err("name")}</label>
      <label><span className={label}>Phone (WhatsApp)</span><input name="phone" required type="tel" inputMode="tel" autoComplete="tel" placeholder="+91 98200 00000" className={input} />{err("phone")}</label>
      <label className="sm:col-span-2"><span className={label}>Email (optional)</span><input name="email" type="email" autoComplete="email" className={input} />{err("email")}</label>
      {kind === "event" && eventTypes?.length ? (
        <label className="sm:col-span-2"><span className={label}>What are you celebrating?</span>
          <select name="eventType" className={input} defaultValue="">
            <option value="" disabled>Choose one</option>
            {eventTypes.map((t) => <option key={t}>{t}</option>)}
            <option>Something else</option>
          </select>
        </label>
      ) : null}
      {kind !== "general" ? (
        <>
          <label><span className={label}>{kind === "event" ? "Date (first day)" : "Check-in"}</span><input name="checkIn" type="date" defaultValue={defaults?.checkIn} className={input} />{err("checkIn")}</label>
          <label><span className={label}>{kind === "event" ? "Until (morning after)" : "Check-out"}</span><input name="checkOut" type="date" defaultValue={defaults?.checkOut} className={input} />{err("checkOut")}</label>
          <label><span className={label}>{kind === "event" ? "Guests (adults)" : "Adults"}</span><input name="adults" type="number" min={1} defaultValue={defaults?.adults} className={input} /></label>
          <label><span className={label}>Children</span><input name="children" type="number" min={0} defaultValue={defaults?.children} className={input} /></label>
        </>
      ) : null}
      {defaults?.interest ? <input type="hidden" name="interest" value={defaults.interest} /> : null}
      <label className="sm:col-span-2"><span className={label}>{kind === "event" ? "Tell us about your plans" : "Anything we should know? (optional)"}</span><textarea name="message" rows={4} className={input} /></label>
      <div aria-hidden className="hidden"><label>Leave this empty<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <label className={cn("flex items-start gap-2 text-sm", dark ? "text-ivory/85" : "text-ink/80")}>
          <input type="checkbox" name="consent" required className="mt-1 size-4 shrink-0 accent-marigold" />
          <span>{CONSENT_TEXT.replace("Privacy Policy.", "")}<Link href="/privacy" target="_blank" className="underline">Privacy Policy</Link>.</span>
        </label>
        {state.fields?.consent ? <p role="alert" className="text-sm text-red-700">{state.fields.consent}</p> : null}
        <button type="submit" disabled={state.status === "sending"} className="btn btn-light px-6 py-3 disabled:opacity-60">{state.status === "sending" ? "Sending…" : submitLabel}</button>
        {state.status === "error" ? <p role="alert" className={dark ? "text-marigold" : "text-[#b3261e]"}>{state.message}</p> : null}
      </div>
    </form>
  );
}
