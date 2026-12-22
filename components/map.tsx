"use client";
import { useState } from "react";
/** Positions come from the owner's own site plan (739 × 680). */
const G: [string, [string, number, number][]][] = [
  ["Stay", [["Papa’s Villa", 506, 352], ["The Nest", 255, 525]]],
  ["Swim", [["Swimming pool", 452, 564], ["Kids’ pool", 457, 433], ["Lakeview plunge pool", 543, 327], ["Hot tub", 228, 546]]],
  ["Gardens", [["Big lawn", 329, 401], ["Bonfire garden", 443, 389], ["Dinner garden", 424, 428], ["Zen garden", 421, 525], ["Kitchen garden", 357, 600]]],
  ["Gather and unwind", [["Amphitheatre", 407, 579], ["Dinner date deck", 270, 565], ["Sunbathing lounge", 474, 496], ["Hanuman mandir", 418, 612]]],
  ["Around you", [["Kurud Lake", 436, 77], ["Parking for 100 cars", 327, 653], ["Generator, for power backup", 521, 422], ["Greendoor, coming soon", 207, 469]]],
];
const ALL = G.flatMap(([, l]) => l);
export function FarmMap() {
  const [on, set] = useState<number | null>(null); let n = 0;
  return <div className="fmap"><div className="mscroll" tabIndex={0} role="group" aria-label="Map of FarmFete"><div className="mbox"><img src="/img/farm-map.webp" width={2217} height={2040} alt="Illustrated map of FarmFete beside Kurud Lake" loading="lazy" />{ALL.map(([t, x, y], i) => <button key={t} type="button" className={on === i ? "on" : ""} style={{ left: `${(x / 739) * 100}%`, top: `${(y / 680) * 100}%` }} onClick={() => set(i)} onMouseEnter={() => set(i)} aria-label={t}>{i + 1}{on === i && <span>{t}</span>}</button>)}</div></div>
    <div className="mlist">{G.map(([g, l]) => <div key={g}><h3>{g}</h3><ul>{l.map(([t]) => { const i = n++; return <li key={t}><button type="button" className={on === i ? "on" : ""} onClick={() => set(i)} onMouseEnter={() => set(i)}><b>{i + 1}</b>{t}</button></li>; })}</ul></div>)}</div></div>;
}
