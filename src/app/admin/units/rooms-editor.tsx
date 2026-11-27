"use client";

import { useState } from "react";
import type { Room } from "@/lib/content/units";

const blankRoom: Room = { name: "", beds: "", bathroom: "", description: "" };

/** Any villa shape: add, remove and reorder rooms. Submits repeated roomName/roomBeds/roomBath/roomDesc values. */
export function RoomsEditor({ initial }: { initial: Room[] }) {
  const [rooms, setRooms] = useState<(Room & { k: number })[]>(initial.map((r, i) => ({ ...r, k: i })));
  const [next, setNext] = useState(initial.length);
  const add = () => { setRooms((r) => [...r, { ...blankRoom, k: next }]); setNext((n) => n + 1); };
  const shift = (i: number, d: -1 | 1) => setRooms((r) => { const n = [...r]; const j = i + d; if (j < 0 || j >= n.length) return r; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const input = "w-full rounded-md border bg-background px-2 py-1.5 text-sm";
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">Rooms (shown on the home&apos;s page)</legend>
      <input type="hidden" name="roomsEditor" value="1" />
      {rooms.length === 0 ? <p className="text-sm text-muted-foreground">No rooms listed. Add bedrooms, a living room, a loft, a deck… in any order.</p> : null}
      <ol className="space-y-3">
        {rooms.map((r, i) => (
          <li key={r.k} className="space-y-2 rounded-md border p-3">
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="space-y-1 text-xs">Room<input name="roomName" defaultValue={r.name} placeholder="Master bedroom" maxLength={60} className={input} /></label>
              <label className="space-y-1 text-xs">Beds<input name="roomBeds" defaultValue={r.beds} placeholder="1 king bed" maxLength={80} className={input} /></label>
              <label className="space-y-1 text-xs">Bathroom<input name="roomBath" defaultValue={r.bathroom} placeholder="Attached" maxLength={60} className={input} /></label>
            </div>
            <label className="block space-y-1 text-xs">Description<textarea name="roomDesc" defaultValue={r.description} rows={2} maxLength={600} className={input} /></label>
            <div className="flex gap-2 text-xs">
              <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" disabled={i === 0} onClick={() => shift(i, -1)}>Move up</button>
              <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" disabled={i === rooms.length - 1} onClick={() => shift(i, 1)}>Move down</button>
              <button type="button" className="rounded border px-2 py-1 text-destructive" onClick={() => setRooms((x) => x.filter((_, j) => j !== i))}>Remove</button>
            </div>
          </li>
        ))}
      </ol>
      <button type="button" onClick={add} className="rounded-md border px-3 py-1.5 text-sm hover:bg-muted">Add a room</button>
    </fieldset>
  );
}
