"use client";

import { useTransition, useState } from "react";
import { Button } from "@/components/ui/button";
import { matchAction, unmatchAction } from "@/app/actions/accounts";

export function MatchButton({ lineId, journalLineId, label }: { lineId: string; journalLineId: string; label: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => { const r = await matchAction(lineId, [journalLineId]); setErr(r?.error ?? null); })}>{pending ? "…" : label}</Button>
      {err ? <span role="alert" className="text-xs text-destructive">{err}</span> : null}
    </span>
  );
}

export function UnmatchButton({ lineId }: { lineId: string }) {
  const [pending, start] = useTransition();
  return <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { await unmatchAction(lineId); })}>Undo</Button>;
}
