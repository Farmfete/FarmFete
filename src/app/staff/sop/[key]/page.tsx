import Link from "next/link";
import { ArrowLeft, Phone } from "lucide-react";
import { sopDetail } from "@/server/staff/sops";
import { currentActor } from "@/lib/access/guard";
import { staffWords } from "@/lib/i18n/server";
import { SOP_ACTIONS, sopActionHref } from "@/lib/sop/actions";
import { BigLink } from "@/components/staff/ui";

// access: sopDetail (people.self; role-filtered)
export default async function Sop({ params, searchParams }: PageProps<"/staff/sop/[key]">) {
  const { key } = await params;
  const sp = await searchParams;
  const booking = typeof sp.booking === "string" ? sp.booking.toUpperCase() : null;
  const s = await sopDetail.page(key, booking);
  const { lang, w } = await staffWords();
  const actor = await currentActor();
  const caretaker = actor.kind === "staff" && actor.permissions.has("booking.checkin");
  const steps = lang === "hi" ? s.stepsHi : s.stepsEn;
  return (
    <div className="space-y-5">
      <Link href="/staff/sop" className="inline-flex min-h-11 items-center gap-1 text-base text-muted-foreground"><ArrowLeft className="size-5" aria-hidden />{w("app.back")}</Link>
      <h1 className="text-2xl font-bold">{lang === "hi" ? s.titleHi : s.titleEn}{booking ? <span className="block text-base font-normal text-muted-foreground">{booking}</span> : null}</h1>
      <ol className="space-y-3">
        {steps.map((t, i) => (
          <li key={i} className="flex gap-3 text-lg leading-snug">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-base font-bold text-primary-foreground">{i + 1}</span>
            <span>{t}</span>
          </li>
        ))}
      </ol>
      {s.call.length ? (
        <section className="space-y-2">
          {s.call.map((c, i) => c.phone ? (
            <a key={i} href={`tel:${c.phone}`} className="flex min-h-14 items-center justify-between gap-2 rounded-xl border-2 border-primary bg-card px-4 text-lg font-semibold">
              <span className="flex items-center gap-2"><Phone className="size-5" aria-hidden />{lang === "hi" ? c.labelHi : c.label}{c.name ? ` · ${c.name}` : ""}</span>
              <span className="tabular-nums">{c.phone}</span>
            </a>
          ) : (
            <p key={i} className="rounded-xl bg-muted px-4 py-3 text-base">{lang === "hi" ? c.labelHi : c.label}{c.name ? ` · ${c.name}` : ""}: —</p>
          ))}
        </section>
      ) : null}
      {s.actions.length ? (
        <section className="grid gap-2">
          {s.actions.filter((a) => (booking && caretaker) || (!SOP_ACTIONS[a].needsBooking && (caretaker || a !== "cash-count"))).map((a) => (
            <BigLink key={a} href={sopActionHref(a, booking)} tone="primary">{SOP_ACTIONS[a][lang]}</BigLink>
          ))}
          {!booking && caretaker && s.actions.some((a) => SOP_ACTIONS[a].needsBooking) ? (
            <BigLink href="/staff/caretaker" tone="default">{w("ct.title")} →</BigLink>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
