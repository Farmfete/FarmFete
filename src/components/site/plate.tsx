/**
 * Illustrated landscape plates: what the site shows wherever a photo hasn't been uploaded yet.
 * They're plainly illustrations (flat hills, sun or moon, one small motif), so nobody mistakes
 * them for the property. Same seed → same picture, so a section looks the same on every visit.
 */
type Motif = "home" | "fire" | "water" | "table" | "trees" | "none";
type Time = "day" | "dusk" | "night";

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function rng(seed: string) {
  let x = hash(seed) || 1;
  return () => {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    return ((x >>> 0) % 10_000) / 10_000;
  };
}

const SKY: Record<Time, [string, string]> = { day: ["#f5f3e6", "#dfe5d3"], dusk: ["#f3d9a6", "#e8a13a"], night: ["#1e2b45", "#2b3c5c"] };
const HILLS: Record<Time, string[]> = {
  day: ["#c8d2bf", "#93a888", "#5f7c58", "#2e5134"],
  dusk: ["#b9b98f", "#7f8f62", "#4c6a45", "#1d3523"],
  night: ["#3b4d63", "#2f4a3f", "#22382c", "#152519"],
};

function ridge(r: () => number, y: number, amp: number, w: number, h: number) {
  const pts = 5;
  let d = `M0 ${h} L0 ${y + (r() - 0.5) * amp}`;
  for (let i = 1; i <= pts; i++) {
    const x = (w / pts) * i;
    const cx = x - w / pts / 2;
    d += ` Q${cx.toFixed(1)} ${(y - amp * (0.4 + r() * 0.6)).toFixed(1)} ${x.toFixed(1)} ${(y + (r() - 0.5) * amp).toFixed(1)}`;
  }
  return `${d} L${w} ${h} Z`;
}

export function Plate({ seed, motif = "none", time, className, label }: { seed: string; motif?: Motif; time?: Time; className?: string; label?: string }) {
  const W = 400, H = 300;
  const r = rng(seed);
  const t: Time = time ?? (["day", "day", "dusk", "night"] as Time[])[Math.floor(r() * 4)];
  const id = `p${hash(seed).toString(36)}`;
  const sunX = 60 + r() * 280;
  const sunY = 60 + r() * 50;
  const hills = HILLS[t];
  const ground = hills[3];
  const fg = t === "night" ? "#f5f3e6" : "#1e2b45";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" className={className} role="img" aria-label={label ?? "Illustration"}>
      <defs>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={SKY[t][0]} />
          <stop offset="1" stopColor={SKY[t][1]} />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#${id}s)`} />
      {t === "night" ? (
        <>
          {Array.from({ length: 14 }, (_, i) => <circle key={i} cx={r() * W} cy={r() * 110} r={0.8 + r()} fill="#f5f3e6" opacity={0.5 + r() * 0.5} />)}
          <mask id={`${id}m`}>
            <rect width={W} height={H} fill="white" />
            <circle cx={sunX + 7} cy={sunY - 4} r={14} fill="black" />
          </mask>
          <circle cx={sunX} cy={sunY} r={16} fill="#f5f3e6" mask={`url(#${id}m)`} />
        </>
      ) : (
        <circle cx={sunX} cy={sunY} r={t === "dusk" ? 30 : 22} fill={t === "dusk" ? "#fbefd2" : "#e8a13a"} opacity={t === "dusk" ? 0.9 : 1} />
      )}
      <path d={ridge(r, 150, 40, W, H)} fill={hills[0]} />
      <path d={ridge(r, 185, 34, W, H)} fill={hills[1]} />
      <path d={ridge(r, 220, 26, W, H)} fill={hills[2]} />
      <path d={`M0 ${H} L0 250 Q${W / 2} ${238 + r() * 10} ${W} 252 L${W} ${H} Z`} fill={ground} />
      {motif === "home" ? (
        <g transform={`translate(${120 + r() * 140} 214)`}>
          <rect x="0" y="16" width="52" height="30" fill="#f5f3e6" />
          <path d="M-6 18 L26 -6 L58 18 Z" fill={t === "night" ? "#e8a13a" : "#1e2b45"} />
          <rect x="20" y="28" width="12" height="18" fill={hills[2]} />
          <rect x="6" y="24" width="9" height="8" fill={t === "night" ? "#e8a13a" : hills[1]} />
        </g>
      ) : null}
      {motif === "fire" ? (
        <g transform="translate(200 250)">
          <path d="M-14 0 Q-10 -26 0 -40 Q4 -24 14 -18 Q16 -8 14 0 Z" fill="#e8a13a" />
          <path d="M-6 0 Q-4 -14 2 -22 Q6 -10 8 0 Z" fill="#fbefd2" />
          <rect x="-22" y="-2" width="44" height="5" rx="2" fill="#5b3b24" transform="rotate(8)" />
          <rect x="-22" y="-2" width="44" height="5" rx="2" fill="#5b3b24" transform="rotate(-8)" />
        </g>
      ) : null}
      {motif === "water" ? (
        <g transform="translate(110 246)">
          <rect x="0" y="0" width="180" height="34" rx="3" fill="#8fb7c7" />
          {[8, 18, 27].map((y) => <path key={y} d={`M10 ${y} q15 -5 30 0 t30 0 t30 0 t30 0 t30 0`} stroke="#f5f3e6" strokeWidth="2" fill="none" opacity="0.7" />)}
        </g>
      ) : null}
      {motif === "table" ? (
        <g transform="translate(100 236)" fill={fg}>
          <rect x="0" y="0" width="200" height="6" />
          <rect x="10" y="6" width="4" height="22" />
          <rect x="186" y="6" width="4" height="22" />
          {[30, 70, 110, 150].map((x) => <circle key={x} cx={x} cy="-6" r="5" fill="#e8a13a" />)}
        </g>
      ) : null}
      {motif === "trees" ? (
        <g fill={hills[3]}>
          {[50, 90, 300, 345].map((x, i) => (
            <g key={x} transform={`translate(${x} ${226 - i * 3})`}>
              <rect x="-2" y="0" width="4" height="22" fill="#5b3b24" />
              <circle cx="0" cy="-6" r={16 + r() * 6} />
            </g>
          ))}
        </g>
      ) : null}
    </svg>
  );
}

/** A sensible motif for a gallery area or content title. */
export function motifFor(text: string): Motif {
  const t = text.toLowerCase();
  if (/bonfire|fire|barbecue|bbq/.test(t)) return "fire";
  if (/pool|swim|water/.test(t)) return "water";
  if (/meal|dining|dinner|food|kitchen|table|birthday|celebrat|event|offsite|wedding/.test(t)) return "table";
  if (/villa|vanity|nest|home|farm|stay|room|cottage/.test(t)) return "home";
  if (/lawn|garden|tree|walk/.test(t)) return "trees";
  return "none";
}
