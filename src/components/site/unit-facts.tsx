import type { SiteUnit } from "@/server/site/content";

/** Sleeping arrangement, capacity and amenities as a definition list. */
export function UnitFacts({ u }: { u: SiteUnit }) {
  const byCat = new Map<string, string[]>();
  for (const a of u.amenities.filter((x) => !/^pet/i.test(x.name))) byCat.set(a.category ?? "Also", [...(byCat.get(a.category ?? "Also") ?? []), a.name]);
  return (
    <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
      <div><dt className="text-sm text-ink/75">Sleeps</dt><dd className="mt-1 text-lg">Up to {u.maxOccupancy} guests ({u.baseOccupancy} included in the price)</dd></div>
      <div>
        <dt className="text-sm text-ink/75">Sleeping arrangement</dt>
        <dd className="mt-1 text-lg">{u.kind === "WHOLE_PROPERTY" ? u.children.join(", ") : `${u.bedrooms} bedroom${u.bedrooms === 1 ? "" : "s"}, ${u.bedCount} bed${u.bedCount === 1 ? "" : "s"}`}{u.bedConfig ? <span className="block text-base text-ink/70">{u.bedConfig}</span> : null}</dd>
      </div>
      <div><dt className="text-sm text-ink/75">Pets</dt><dd className="mt-1 text-lg">{u.petsAllowed ? "Welcome" : "Not in this home"}</dd></div>
      {[...byCat].map(([cat, names]) => (
        <div key={cat}><dt className="text-sm text-ink/75">{cat}</dt><dd className="mt-1 text-lg">{names.join(", ")}</dd></div>
      ))}
    </dl>
  );
}
