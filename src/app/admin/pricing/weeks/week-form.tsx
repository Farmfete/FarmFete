"use client";

import { useState, type ReactNode } from "react";
import { ActionForm } from "@/components/forms/form";
import { weekChangeAction } from "../actions";

/** The week table plus the change to apply to the ticked weeks. */
export function WeekForm({ unitId, unitName, allUnitIds, villaCount, children }: { unitId: string; unitName: string; allUnitIds: string[]; villaCount: number; children: ReactNode }) {
  const [mode, setMode] = useState<"set" | "clear">("set");
  const [type, setType] = useState("PERCENT");
  const field = "h-9 rounded-md border bg-background px-2 text-sm";
  return (
    <ActionForm action={weekChangeAction} submitLabel={mode === "set" ? "Apply to ticked weeks" : "Remove from ticked weeks"} className="space-y-4 rounded-lg border bg-card p-4">
      <input type="hidden" name="unitId" value={unitId} />
      {allUnitIds.map((id) => <input key={id} type="hidden" name="allUnitIds" value={id} />)}
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm"><span className="block font-medium">Do</span>
          <select name="mode" value={mode} onChange={(e) => setMode(e.target.value as "set")} className={field}>
            <option value="set">Set a price change</option><option value="clear">Remove the week&apos;s change</option>
          </select>
        </label>
        {mode === "set" ? (
          <>
            <label className="space-y-1 text-sm"><span className="block font-medium">Change by</span>
              <select name="adjustType" value={type} onChange={(e) => setType(e.target.value)} className={field}>
                <option value="PERCENT">Percentage (%)</option><option value="AMOUNT">Amount per night (₹ more or less)</option><option value="FIXED">Fixed nightly price (₹)</option>
              </select>
            </label>
            <label className="space-y-1 text-sm"><span className="block font-medium">{type === "PERCENT" ? "Percent" : "Rupees"}</span>
              <input name="value" required inputMode="decimal" placeholder={type === "PERCENT" ? "20 or -10" : type === "AMOUNT" ? "1500 or -1000" : "15000"} className={`${field} w-32`} />
            </label>
            <label className="space-y-1 text-sm"><span className="block font-medium">Minimum stay (optional)</span>
              <input name="minNights" type="number" min={1} max={14} placeholder="nights" className={`${field} w-28`} />
            </label>
          </>
        ) : null}
        {villaCount > 1 ? (
          <label className="flex h-9 items-center gap-2 text-sm"><input type="checkbox" name="allVillas" className="size-4" />Same for all villas</label>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">Ticked weeks change for {unitName} only, unless you tick &ldquo;Same for all villas&rdquo;.</p>
      <div className="overflow-x-auto">{children}</div>
    </ActionForm>
  );
}
