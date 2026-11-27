"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { confirmCancel } from "@/app/guest/(portal)/b/[code]/actions";

export function CancelConfirm({ code, refundPaise, selfService }: { code: string; refundPaise: number; selfService: boolean }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true); setError(null);
    const r = await confirmCancel(code, refundPaise, reason);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    router.push(`/guest/b/${code}`);
  }
  return (
    <div className="space-y-4">
      <label className="block text-sm">Reason (optional)<textarea rows={2} className="w-full rounded-md border px-3 py-2 text-sm" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={sure} onChange={(e) => setSure(e.target.checked)} /> {selfService ? "I want to cancel this booking. I understand this can't be undone." : "Send my cancellation request to the manager."}</label>
      {error ? <p role="alert" className="rounded-md bg-amber-100 p-3 text-sm">{error}</p> : null}
      <Button variant="destructive" disabled={!sure || busy} onClick={go}>{busy ? "Working…" : selfService ? "Cancel booking" : "Request cancellation"}</Button>
    </div>
  );
}
