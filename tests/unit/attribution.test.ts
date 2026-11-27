import { describe, expect, it } from "vitest";
import { decodeTouch, encodeTouch, readAttribution, sourceLabel, touchFrom } from "@/lib/attribution";

const now = new Date("2026-11-19T10:00:00Z");
describe("attribution", () => {
  it("captures campaign parameters and the landing page", () => {
    const t = touchFrom(new URL("https://farmfete.in/stay?utm_source=instagram&utm_medium=social&utm_campaign=diwali&x=1"), null, now)!;
    expect(t).toEqual({ utm_source: "instagram", utm_medium: "social", utm_campaign: "diwali", landing: "/stay", at: now.toISOString() });
  });
  it("captures outside referrers but not internal navigation or plain direct visits", () => {
    expect(touchFrom(new URL("https://farmfete.in/"), "https://www.google.com/search?q=farmstay", now)).toMatchObject({ referrer: "https://www.google.com/search" });
    expect(touchFrom(new URL("https://farmfete.in/stay"), "https://farmfete.in/", now)).toBeNull();
    expect(touchFrom(new URL("https://farmfete.in/stay"), null, now)).toBeNull();
  });
  it("round-trips through a cookie and strips anything odd", () => {
    const t = touchFrom(new URL("https://farmfete.in/?gclid=abc123&utm_source=<script>"), null, now)!;
    expect(t.utm_source).toBe("script");
    expect(decodeTouch(encodeTouch(t))).toEqual(t);
    expect(decodeTouch("not json")).toBeNull();
  });
  it("labels the source for staff", () => {
    const cookies: Record<string, string> = { ff_lt: encodeTouch({ utm_source: "google", utm_medium: "cpc" }) };
    expect(sourceLabel(readAttribution((n) => cookies[n]))).toBe("google / cpc");
    expect(sourceLabel({ firstTouch: { referrer: "https://www.instagram.com/" }, lastTouch: null })).toBe("instagram.com");
    expect(sourceLabel(null)).toBe("direct");
  });
});
