import Link from "next/link";
import { LifeBuoy } from "lucide-react";
import { sopLibrary } from "@/server/staff/sops";
import type { Lang } from "@/lib/i18n/staff";

/** "What to do if…" links for this screen (only the SOPs meant for this person's role). */
export async function SopPanel({ keys, lang, title, booking }: { keys: readonly string[]; lang: Lang; title: string; booking?: string | null }) {
  const list = await sopLibrary.page(keys);
  if (!list.length) return null;
  return (
    <section aria-label={title} className="rounded-2xl bg-sky-50 p-3 dark:bg-sky-950/50">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-sky-900 dark:text-sky-100"><LifeBuoy className="size-4" aria-hidden />{title}</h2>
      <ul className="grid gap-2">
        {list.map((s) => (
          <li key={s.key}>
            <Link href={`/staff/sop/${s.key}${booking ? `?booking=${booking}` : ""}`} className="flex min-h-12 items-center rounded-xl bg-card px-3 text-base font-medium">
              {lang === "hi" ? s.titleHi : s.titleEn}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
