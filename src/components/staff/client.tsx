"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Camera, Minus, Plus, Printer, X } from "lucide-react";
import { cn } from "@/lib/utils";

type FormState = { ok?: boolean; message?: string; error?: string; fieldErrors?: Record<string, string> } | undefined;
type Action = (prev: FormState, form: FormData) => Promise<FormState>;

/** A form with one big submit button; files and typed text survive an error. */
export function BigForm({ action, children, submit, pending = "…", tone = "primary", reset = false, className }: {
  action: Action; children?: React.ReactNode; submit: string; pending?: string; tone?: "primary" | "danger" | "default"; reset?: boolean; className?: string;
}) {
  const [state, dispatch, busy] = useActionState(action, undefined);
  const [, start] = useTransition();
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!state?.ok) return;
    if (reset) ref.current?.reset();
    // a new request key after each save (the previous one is spent)
    const k = ref.current?.querySelector<HTMLInputElement>('input[name="requestKey"]');
    if (k) k.value = uuid();
  }, [state, reset]);
  return (
    <form ref={ref} className={cn("space-y-3", className)} onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); start(() => dispatch(d)); }}>
      {children}
      {state?.fieldErrors ? <ul className="text-sm text-destructive">{Object.values(state.fieldErrors).map((m, i) => <li key={i}>{m}</li>)}</ul> : null}
      <button
        type="submit" disabled={busy}
        className={cn("flex min-h-14 w-full items-center justify-center rounded-xl px-4 text-lg font-semibold disabled:opacity-60 active:scale-[0.98]",
          tone === "primary" && "bg-primary text-primary-foreground", tone === "danger" && "bg-destructive text-white", tone === "default" && "border-2 bg-card")}
      >
        {busy ? pending : submit}
      </button>
      {state?.error ? <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-base font-medium text-destructive">{state.error}</p> : null}
      {state?.ok ? <p role="status" className="rounded-lg bg-emerald-50 p-3 text-center text-lg font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">{state.message ?? "✓"}</p> : null}
    </form>
  );
}

/** − n + : numbers without the keyboard. */
export function Stepper({ name, label, value = 0, min = 0, max = 60 }: { name: string; label: string; value?: number; min?: number; max?: number }) {
  const [n, setN] = useState(value);
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-base font-medium">{label}</span>
      <div className="flex items-center gap-2">
        <button type="button" aria-label={`${label} −`} onClick={() => setN((x) => Math.max(min, x - 1))} className="grid size-12 place-items-center rounded-xl border-2 bg-card"><Minus aria-hidden /></button>
        <output aria-live="polite" className="w-10 text-center text-2xl font-bold tabular-nums">{n}</output>
        <button type="button" aria-label={`${label} +`} onClick={() => setN((x) => Math.min(max, x + 1))} className="grid size-12 place-items-center rounded-xl border-2 bg-card"><Plus aria-hidden /></button>
        <input type="hidden" name={name} value={n} />
      </div>
    </div>
  );
}

/** Children's ages: a stepper for how many, then a big age picker per child. */
export function ChildAges({ label, ageLabel, initial = [] }: { label: string; ageLabel: string; initial?: number[] }) {
  const [ages, setAges] = useState<number[]>(initial);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-base font-medium">{label}</span>
        <div className="flex items-center gap-2">
          <button type="button" aria-label={`${label} −`} onClick={() => setAges((a) => a.slice(0, -1))} className="grid size-12 place-items-center rounded-xl border-2 bg-card"><Minus aria-hidden /></button>
          <output className="w-10 text-center text-2xl font-bold tabular-nums">{ages.length}</output>
          <button type="button" aria-label={`${label} +`} onClick={() => setAges((a) => (a.length < 20 ? [...a, 8] : a))} className="grid size-12 place-items-center rounded-xl border-2 bg-card"><Plus aria-hidden /></button>
        </div>
      </div>
      {ages.map((age, i) => (
        <label key={i} className="flex items-center justify-between gap-3 pl-4 text-sm">
          {ageLabel} {i + 1}
          <select name="childAge" value={age} onChange={(e) => setAges((a) => a.map((x, j) => (j === i ? Number(e.target.value) : x)))} className="h-12 w-24 rounded-xl border-2 bg-card px-2 text-lg">
            {Array.from({ length: 18 }, (_, k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
      ))}
    </div>
  );
}

/** Big radio buttons in a row. */
export function Choice({ name, options, value, onChange }: { name: string; options: { value: string; label: string }[]; value?: string; onChange?: (v: string) => void }) {
  const [v, setV] = useState(value ?? options[0]?.value);
  return (
    <div role="radiogroup" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(options.length, 3)}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <label key={o.value} className={cn("flex min-h-14 cursor-pointer items-center justify-center rounded-xl border-2 px-2 text-center text-base font-semibold", v === o.value ? "border-primary bg-primary/10 text-primary" : "bg-card")}>
          <input type="radio" name={name} value={o.value} checked={v === o.value} onChange={() => { setV(o.value); onChange?.(o.value); }} className="sr-only" />
          {o.label}
        </label>
      ))}
    </div>
  );
}

/** Camera button: opens the back camera on a phone, shows how many photos are attached. */
export function PhotoInput({ name, label, multiple = false, required = false, pdf = false }: { name: string; label: string; multiple?: boolean; required?: boolean; pdf?: boolean }) {
  const [files, setFiles] = useState<string[]>([]);
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div>
      <label className="flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed bg-card px-4 text-base font-semibold">
        <Camera className="size-6" aria-hidden />
        {label}{files.length ? ` (${files.length})` : ""}
        <input
          ref={ref} type="file" name={name} accept={pdf ? "image/*,application/pdf" : "image/*"} capture="environment" multiple={multiple} required={required} className="sr-only"
          onChange={(e) => setFiles([...(e.currentTarget.files ?? [])].map((f) => f.name))}
        />
      </label>
      {files.length ? (
        <p className="mt-1 flex items-center justify-between text-sm text-muted-foreground">
          {files.join(", ")}
          <button type="button" aria-label="Remove photos" onClick={() => { if (ref.current) ref.current.value = ""; setFiles([]); }} className="p-2"><X className="size-4" aria-hidden /></button>
        </p>
      ) : null}
    </div>
  );
}

/** Running total of a cash count (notes × face value + coins). */
export function CashCounter({ notes, notesLabel, coinsLabel, totalLabel }: { notes: readonly number[]; notesLabel: string; coinsLabel: string; totalLabel: string }) {
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [coins, setCoins] = useState("");
  const total = notes.reduce((s, n) => s + n * (counts[n] ?? 0), 0) + (Number(coins) || 0);
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">{notesLabel}</p>
      {notes.map((n) => (
        <div key={n} className="flex items-center justify-between gap-2">
          <span className="w-16 text-lg font-bold tabular-nums">₹{n}</span>
          <div className="flex items-center gap-2">
            <button type="button" aria-label={`₹${n} −`} onClick={() => setCounts((c) => ({ ...c, [n]: Math.max(0, (c[n] ?? 0) - 1) }))} className="grid size-12 place-items-center rounded-xl border-2 bg-card"><Minus aria-hidden /></button>
            <input name={`n${n}`} inputMode="numeric" aria-label={`₹${n} notes`} value={counts[n] ?? 0} onChange={(e) => setCounts((c) => ({ ...c, [n]: Number(e.target.value.replace(/\D/g, "")) || 0 }))} className="h-12 w-16 rounded-xl border-2 bg-card text-center text-xl font-bold tabular-nums" />
            <button type="button" aria-label={`₹${n} +`} onClick={() => setCounts((c) => ({ ...c, [n]: (c[n] ?? 0) + 1 }))} className="grid size-12 place-items-center rounded-xl border-2 bg-card"><Plus aria-hidden /></button>
          </div>
          <span className="w-20 text-right tabular-nums text-muted-foreground">₹{(n * (counts[n] ?? 0)).toLocaleString("en-IN")}</span>
        </div>
      ))}
      <label className="flex items-center justify-between gap-2">
        <span className="text-base font-medium">{coinsLabel}</span>
        <input name="coins" inputMode="decimal" value={coins} onChange={(e) => setCoins(e.target.value.replace(/[^\d.]/g, ""))} className="h-12 w-32 rounded-xl border-2 bg-card px-3 text-right text-xl font-bold tabular-nums" />
      </label>
      <p className="flex justify-between border-t-2 pt-2 text-xl font-bold"><span>{totalLabel}</span><span className="tabular-nums">₹{total.toLocaleString("en-IN")}</span></p>
    </div>
  );
}

export function PrintButton({ label }: { label: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="flex min-h-12 items-center gap-2 rounded-xl border-2 bg-card px-4 font-semibold print:hidden">
      <Printer className="size-5" aria-hidden /> {label}
    </button>
  );
}

/** A request key per form render: a double tap on a slow phone saves once. */
export function RequestKey() {
  const [k] = useState(uuid);
  return <input type="hidden" name="requestKey" defaultValue={k} />;
}

function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  const h = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16));
  h[12] = "4";
  h[16] = ((parseInt(h[16], 16) & 3) | 8).toString(16);
  const s = h.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}
