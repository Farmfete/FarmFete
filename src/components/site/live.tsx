import { connection } from "next/server";
import { publicFromPrices, publicNights, propertyToday } from "@/server/availability/public";
import { NightStrip } from "./night-strip";
import { inr } from "./links";

/** Request-time bits (they depend on today's date): rendered inside <Suspense>, data cached briefly. */
export async function LiveNights({ heading, hint, labels }: { heading: string; hint: string; labels: Record<string, string> }) {
  await connection();
  const today = await propertyToday();
  return <NightStrip nights={await publicNights(today, 30)} heading={heading} hint={hint} labels={labels} />;
}

export function NightsFallback({ heading, hint, labels }: { heading: string; hint: string; labels: Record<string, string> }) {
  return <NightStrip nights={null} heading={heading} hint={hint} labels={labels} />;
}

/** Reserves the "from ₹X / night" line while the price streams in. */
export function FromPriceSlot({ className }: { className?: string }) {
  return <span className={`${className ?? ""} invisible`} aria-hidden>from ₹00,000 / night</span>;
}

export async function FromPrice({ unitId, className }: { unitId: string; className?: string }) {
  await connection();
  const prices = await publicFromPrices(await propertyToday());
  const p = prices[unitId];
  return p ? <span className={className}>from {inr(p)} / night</span> : null;
}

export async function fromPrices() {
  await connection();
  return publicFromPrices(await propertyToday());
}
