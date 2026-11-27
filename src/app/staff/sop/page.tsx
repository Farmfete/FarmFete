import Link from "next/link";
import { sopLibrary } from "@/server/staff/sops";
import { staffWords } from "@/lib/i18n/server";

// access: sopLibrary (people.self)
export default async function Sops() {
  const list = await sopLibrary.page();
  const { lang, w } = await staffWords();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{w("app.help")}</h1>
      <ul className="grid gap-2">
        {list.map((s) => (
          <li key={s.key}><Link href={`/staff/sop/${s.key}`} className="flex min-h-14 items-center rounded-xl border-2 bg-card px-4 text-lg font-semibold">{lang === "hi" ? s.titleHi : s.titleEn}</Link></li>
        ))}
      </ul>
    </div>
  );
}
