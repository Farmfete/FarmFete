import { ActionButton } from "@/components/forms/form";

type Act = Parameters<typeof ActionButton>[0]["action"];
/** Up / down buttons: keyboard-friendly reordering. */
export function Reorder({ up, down, first, last, label }: { up: Act; down: Act; first: boolean; last: boolean; label: string }) {
  return (
    <span className="inline-flex gap-1" aria-label={`Move ${label}`}>
      {!first ? <ActionButton action={up} label="↑ Up" pendingLabel="…" /> : null}
      {!last ? <ActionButton action={down} label="↓ Down" pendingLabel="…" /> : null}
    </span>
  );
}
