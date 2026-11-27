"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { whatsappHref } from "./links";

/** WhatsApp button (prefilled with the page they're on) + sticky "Check availability" on mobile. */
export function Floating({ whatsapp, message }: { whatsapp: string | null; message: string }) {
  const path = usePathname();
  if (path.startsWith("/book")) return null;
  const text = path === "/" ? message : `${message} (I was looking at ${path})`;
  return (
    <>
      {whatsapp ? (
        <a
          href={whatsappHref(whatsapp, text)}
          aria-label="Message us on WhatsApp"
          className="fixed bottom-20 right-4 z-40 grid size-14 place-items-center rounded-full bg-[#25d366] text-white shadow-lg shadow-ink/25 lg:bottom-6"
        >
          <svg viewBox="0 0 32 32" className="size-7" aria-hidden fill="currentColor">
            <path d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3Zm0 23.6c-2 0-4-.5-5.7-1.6l-.4-.2-3.9 1 1-3.8-.3-.4A10.6 10.6 0 1 1 16 26.6Zm5.8-7.9c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2l-1 1.2c-.2.2-.4.2-.7.1a8.7 8.7 0 0 1-4.3-3.8c-.3-.6.3-.5.9-1.7.1-.2 0-.4 0-.6l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.2 1.1-1.2 2.8s1.2 3.2 1.4 3.5c.2.2 2.4 3.6 5.8 5.1 2.2.9 3 1 4.1.8.7-.1 1.9-.8 2.2-1.5.3-.7.3-1.4.2-1.5-.1-.1-.3-.2-.6-.3Z" />
          </svg>
        </a>
      ) : null}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-ink/10 bg-ivory/95 px-4 py-3 backdrop-blur lg:hidden" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
        <Link href="/#nights" className="btn btn-main block py-3">Check availability</Link>
      </div>
    </>
  );
}
