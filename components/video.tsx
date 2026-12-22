"use client";
import { useEffect, useRef, useState } from "react"; import { VIDEO_PART, VIDEO_PARTS } from "@/lib/content";
/** Plays silently over the main photo. The photo stays if the visitor saves data, prefers less motion, or the phone won't autoplay. */
export function HeroVideo({ id, parts }: { id: string; parts: number }) {
  const ref = useRef<HTMLVideoElement>(null), [src, setSrc] = useState(""), [on, setOn] = useState(false), [paused, setPaused] = useState(false);
  useEffect(() => {
    const c = (navigator as any).connection; if (matchMedia("(prefers-reduced-motion: reduce)").matches || c?.saveData || /(^|-)2g|3g/.test(c?.effectiveType ?? "")) return;
    const stop = new AbortController(); let url = "";
    const go = async () => { try { const b = await Promise.all(Array.from({ length: parts }, async (_, n) => { const r = await fetch(`/video/${id}?n=${n}`, { signal: stop.signal }); if (!r.ok) throw new Error(); return r.blob(); })); if (!stop.signal.aborted) setSrc((url = URL.createObjectURL(new Blob(b, { type: "video/mp4" })))); } catch { /* the photo stays */ } };
    if (document.readyState === "complete") go(); else window.addEventListener("load", go, { once: true, signal: stop.signal });
    return () => { stop.abort(); if (url) URL.revokeObjectURL(url); };
  }, [id, parts]);
  useEffect(() => { const v = ref.current; if (src && v) { v.muted = true; v.play().catch(() => {}); } }, [src]);
  if (!src) return null;
  return <><video ref={ref} src={src} muted loop playsInline autoPlay aria-hidden className={on ? "on" : ""} onPlaying={() => { setOn(true); setPaused(false); }} onPause={() => setPaused(true)} />
    {on && <button type="button" className="vbtn" onClick={() => { const v = ref.current!; if (v.paused) v.play().catch(() => {}); else v.pause(); }}>{paused ? "Play video" : "Pause video"}</button>}</>;
}
const SECONDS = 20;
/** A message meant for the owner, unlike errors from the converter. */
class Say extends Error {}
/** Trims, shrinks and silences a video on the owner's own device, then uploads it in pieces. Location details are dropped. */
export function VideoUpload({ has }: { has: boolean }) {
  const input = useRef<HTMLInputElement>(null), player = useRef<HTMLVideoElement>(null), [file, setFile] = useState<File | null>(null), [url, setUrl] = useState(""), [from, setFrom] = useState(0), [msg, setMsg] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const choose = (f: File | null) => { if (url) URL.revokeObjectURL(url); setFile(f); setUrl(f ? URL.createObjectURL(f) : ""); setFrom(0); setErr(""); setMsg(""); if (input.current) input.current.value = ""; };
  useEffect(() => { if (!busy) return; const h = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener("beforeunload", h); return () => removeEventListener("beforeunload", h); }, [busy]);
  async function shrink(f: File, start: number): Promise<Blob> {
    const m = await import("mediabunny"), source = new m.Input({ source: new m.BlobSource(f), formats: m.ALL_FORMATS }), track = await source.getPrimaryVideoTrack(); if (!track) throw new Say("That file has no video in it.");
    const w = await track.getDisplayWidth(), h = await track.getDisplayHeight(), k = Math.min(1, 1600 / w, 1600 / h), size = { width: Math.round((w * k) / 2) * 2, height: Math.round((h * k) / 2) * 2 };
    const codec = await m.getFirstEncodableVideoCodec(["avc", "vp9"], { ...size, bitrate: 2_200_000 }); if (!codec) throw new Say("This browser can’t prepare videos. Please try the latest Chrome, Safari or Edge.");
    const base = Math.max(0, await track.getFirstTimestamp()), target = new m.BufferTarget(), output = new m.Output({ format: new m.Mp4OutputFormat({ fastStart: "in-memory" }), target });
    const c = await m.Conversion.init({ input: source, output, tracks: "primary", tags: {}, copy: false, trim: { start: base + start, end: base + start + SECONDS }, audio: { discard: true }, video: { ...size, fit: "contain", codec, bitrate: 2_200_000, frameRate: 30, keyFrameInterval: 5, allowRotationMetadata: false } });
    if (!c.isValid || !c.utilizedTracks.length) throw new Say("This browser can’t open that kind of video. Try Safari on the iPhone or Mac it came from, or save it as an MP4 first.");
    c.onProgress = (p) => setMsg(`Shrinking the video… ${Math.round(p * 100)}%`); await c.execute(); return new Blob([target.buffer!], { type: "video/mp4" });
  }
  async function send() {
    if (!file) return; setBusy(true); setErr(""); setMsg("Opening the video…"); player.current?.pause();
    try {
      const v = await shrink(file, from), of = Math.ceil(v.size / VIDEO_PART); if (of > VIDEO_PARTS) throw new Say("The video is still too big after shrinking. Choose a calmer clip.");
      let id = ""; for (let n = 0; n < of; n++) { setMsg(`Uploading… ${Math.round((n / of) * 100)}%`); const r = await fetch(`/admin/video?n=${n}&of=${of}&id=${id}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: v.slice(n * VIDEO_PART, (n + 1) * VIDEO_PART) }); if (!r.ok) throw new Say("The upload stopped. Check your connection and try again."); id = (await r.json()).id; }
      setBusy(false); setMsg("Done. The new video is on the home page."); setTimeout(() => location.assign("/admin/website?ok=" + encodeURIComponent("The new video is on the home page.")), 50);
    } catch (e) { console.error(e); setErr(e instanceof Say ? e.message : "That video didn’t work here. Try an MP4 file, or a different browser."); setMsg(""); setBusy(false); }
  }
  return <div style={{ marginTop: 10 }}><input ref={input} hidden type="file" accept="video/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) choose(f); }} />
    {url && <div><video ref={player} src={url} controls muted playsInline preload="metadata" className="vprev" onSeeked={(e) => setFrom(e.currentTarget.currentTime)} onPause={(e) => setFrom(e.currentTarget.currentTime)} /><p className="hint" style={{ margin: "8px 0" }}>Pause the video where you’d like it to begin. We’ll use up to {SECONDS} seconds from there, without sound. It starts at {Math.floor(from / 60)}:{String(Math.floor(from % 60)).padStart(2, "0")}.</p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}><button type="button" className="btn small" disabled={busy} onClick={send}>{busy ? "Working…" : "Put it on the website"}</button><button type="button" className="btn small line" disabled={busy} onClick={() => choose(null)}>Cancel</button></div>{busy && <p className="hint" style={{ margin: "8px 0 0" }}>Keep this page open until it finishes.</p>}</div>}
    {!url && <button type="button" className="btn small line" onClick={() => input.current?.click()}>{has ? "Change video" : "Add video"}</button>}{msg && <p role="status" style={{ margin: "10px 0 0" }}>{msg}</p>}{err && <p className="err" role="alert" style={{ marginTop: 10 }}>{err}</p>}</div>;
}
