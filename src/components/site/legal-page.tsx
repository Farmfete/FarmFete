import { PageHero } from "@/components/site/site-header";
import type { LegalPage } from "@/lib/legal/pages";

export function LegalPageView({ page }: { page: LegalPage }) {
  return (
    <>
      <PageHero title={page.title} />
      <article className="mx-auto max-w-3xl px-5 py-14 text-lg leading-relaxed sm:px-8">
        <p className="text-sm text-ink/70">{page.updated}</p>
        <p className="mt-4">{page.intro}</p>
        {page.sections.map((s) => (
          <section key={s.heading} className="mt-10">
            <h2 className="font-display text-2xl">{s.heading}</h2>
            {s.body.length > 1 ? <ul className="mt-3 list-disc space-y-2 pl-6">{s.body.map((p, i) => <li key={i}>{p}</li>)}</ul> : <p className="mt-3">{s.body[0]}</p>}
          </section>
        ))}
      </article>
    </>
  );
}
