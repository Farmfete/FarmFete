import Link from "next/link";
import { Phone, MessageCircle } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatINR } from "@/lib/format/money";

/** Big, thumb-sized link button (min 56px tall). */
export function BigLink({ href, children, icon: Icon, tone = "default", className }: { href: string; children: React.ReactNode; icon?: LucideIcon; tone?: "default" | "primary" | "danger" | "quiet"; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "flex min-h-14 items-center justify-center gap-2 rounded-xl px-4 text-base font-semibold active:scale-[0.98]",
        tone === "primary" && "bg-primary text-primary-foreground",
        tone === "danger" && "bg-destructive text-white",
        tone === "default" && "border-2 border-border bg-card",
        tone === "quiet" && "bg-muted text-foreground",
        className,
      )}
    >
      {Icon ? <Icon className="size-5 shrink-0" aria-hidden /> : null}
      {children}
    </Link>
  );
}

/** Call and WhatsApp the guest, side by side. */
export function ContactButtons({ phone, callLabel, waLabel, waText }: { phone: string | null; callLabel: string; waLabel: string; waText?: string }) {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return (
    <div className="grid grid-cols-2 gap-2">
      <a href={`tel:${phone}`} className="flex min-h-14 items-center justify-center gap-2 rounded-xl border-2 border-border bg-card text-base font-semibold"><Phone className="size-5" aria-hidden />{callLabel}</a>
      <a href={`https://wa.me/${digits}${waText ? `?text=${encodeURIComponent(waText)}` : ""}`} target="_blank" rel="noreferrer" className="flex min-h-14 items-center justify-center gap-2 rounded-xl border-2 border-emerald-600/50 bg-emerald-50 text-base font-semibold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100"><MessageCircle className="size-5" aria-hidden />{waLabel}</a>
    </div>
  );
}

export function Step({ n, title, done, id, children }: { n: number; title: string; done?: boolean; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`step-${n}`} className="scroll-mt-16 rounded-2xl border-2 bg-card p-4">
      <h2 id={`step-${n}`} className="mb-3 flex items-center gap-3 text-lg font-semibold">
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold", done ? "bg-emerald-600 text-white" : "bg-muted")}>{done ? "✓" : n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A labelled fact on a guest card. */
export function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

/** The amount to collect, impossible to miss. */
export function CollectBadge({ paise, label, paidLabel }: { paise: number; label: string; paidLabel: string }) {
  return paise > 0 ? (
    <div className="rounded-xl bg-amber-100 px-4 py-3 text-amber-950 dark:bg-amber-900/60 dark:text-amber-50">
      <div className="text-xs font-medium">{label}</div>
      <div className="text-2xl font-bold tabular-nums">{formatINR(paise, { decimals: 0 })}</div>
    </div>
  ) : (
    <div className="rounded-xl bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">{paidLabel}</div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border-2 border-dashed p-5 text-center text-muted-foreground">{children}</p>;
}
