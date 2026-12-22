"use client";
import { useEffect, useState } from "react";
/** Steps aside while the date search is on screen, so it never covers the button there. */
export function WaButton({ href }: { href: string }) {
  const [away, set] = useState(false);
  useEffect(() => { const el = document.querySelector(".hero .search"); if (!el) return; set(true); const o = new IntersectionObserver(([e]) => set(e.isIntersecting || e.boundingClientRect.top > 0)); o.observe(el); return () => o.disconnect(); }, []);
  return <a className={`wa noprint${away ? " away" : ""}`} href={href}>WhatsApp us</a>;
}
