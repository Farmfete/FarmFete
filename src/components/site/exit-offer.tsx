"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/**
 * Optional exit-intent offer (off unless switched on in Admin > Website Content). Desktop only:
 * shows once per visitor when the pointer leaves through the top of the window.
 */
export function ExitOffer({ offer }: { offer: { title: string; body: string; code: string | null } | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!offer || window.matchMedia("(pointer: coarse)").matches) return;
    try { if (localStorage.getItem("ff_exit_seen")) return; } catch { return; }
    const onLeave = (e: MouseEvent) => {
      if (e.clientY > 0 || e.relatedTarget) return;
      try { localStorage.setItem("ff_exit_seen", "1"); } catch { /* fine */ }
      setOpen(true);
      document.removeEventListener("mouseout", onLeave);
    };
    const t = setTimeout(() => document.addEventListener("mouseout", onLeave), 8_000);
    return () => { clearTimeout(t); document.removeEventListener("mouseout", onLeave); };
  }, [offer]);
  useEffect(() => { if (open) ref.current?.showModal(); }, [open]);
  if (!offer) return null;
  return (
    <dialog ref={ref} onClose={() => setOpen(false)} className="m-auto max-w-md rounded-2xl bg-ivory p-8 text-ink backdrop:bg-ink/60">
      <h2 className="font-display text-3xl">{offer.title}</h2>
      {offer.body ? <p className="mt-3 leading-relaxed">{offer.body}</p> : null}
      {offer.code ? <p className="mt-4">Use code <span className="rounded bg-marigold/30 px-2 py-1 font-semibold tracking-wide">{offer.code}</span> when you book.</p> : null}
      <form method="dialog" className="mt-6 flex gap-3">
        <Link href="/#nights" onClick={() => ref.current?.close()} className="btn btn-main">Check dates</Link>
        <button className="rounded-full px-4 py-2.5 text-ink/70 hover:text-ink">Close</button>
      </form>
    </dialog>
  );
}
