/**
 * Minimal RFC 5545 support for OTA calendar sync (Airbnb, Booking.com, MakeMyTrip, Agoda…).
 * Only what availability needs: VEVENT UID / DTSTART / DTEND / SUMMARY / STATUS.
 */

export type IcalEvent = {
  uid: string;
  /** All-day: YYYY-MM-DD. Timed: ISO instant. */
  start: { date: string } | { instant: string };
  end: { date: string } | { instant: string };
  summary?: string;
  cancelled?: boolean;
};

/** Undo RFC 5545 line folding (CRLF + space/tab continues the previous line). */
function unfold(text: string): string[] {
  return text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function unescape(v: string) {
  return v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");
}

function parseValue(params: string, value: string): IcalEvent["start"] | null {
  const v = value.trim();
  if (/VALUE=DATE(?!-)/i.test(params) || /^\d{8}$/.test(v)) {
    const m = v.match(/^(\d{4})(\d{2})(\d{2})$/);
    return m ? { date: `${m[1]}-${m[2]}-${m[3]}` } : null;
  }
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  // Floating or TZID times: treat as property-local by the caller; we keep UTC only when Z.
  return { instant: m[7] ? `${iso}Z` : iso };
}

export function parseIcal(text: string): IcalEvent[] {
  const events: IcalEvent[] = [];
  let cur: Partial<IcalEvent> | null = null;
  for (const line of unfold(text)) {
    if (/^BEGIN:VEVENT/i.test(line)) cur = {};
    else if (/^END:VEVENT/i.test(line)) {
      if (cur?.uid && cur.start) {
        // DTEND is optional; a single all-day event ends the next day.
        if (!cur.end && "date" in cur.start) {
          const d = new Date(`${cur.start.date}T00:00:00Z`);
          d.setUTCDate(d.getUTCDate() + 1);
          cur.end = { date: d.toISOString().slice(0, 10) };
        }
        if (cur.end) events.push(cur as IcalEvent);
      }
      cur = null;
    } else if (cur) {
      const idx = line.indexOf(":");
      if (idx < 0) continue;
      const [name, ...paramParts] = line.slice(0, idx).split(";");
      const params = paramParts.join(";");
      const value = line.slice(idx + 1);
      switch (name.toUpperCase()) {
        case "UID": cur.uid = value.trim(); break;
        case "DTSTART": cur.start = parseValue(params, value) ?? undefined; break;
        case "DTEND": cur.end = parseValue(params, value) ?? undefined; break;
        case "SUMMARY": cur.summary = unescape(value).trim(); break;
        case "STATUS": cur.cancelled = /CANCELLED/i.test(value); break;
      }
    }
  }
  return events;
}

const esc = (v: string) => v.replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n");
const ymd = (date: string) => date.replace(/-/g, "");
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** Fold lines longer than 75 octets (RFC 5545 §3.1). */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest, "utf8") > 75) {
    let cut = 75;
    while (Buffer.byteLength(rest.slice(0, cut), "utf8") > 75) cut--;
    out.push(rest.slice(0, cut));
    rest = " " + rest.slice(cut);
  }
  out.push(rest);
  return out.join("\r\n");
}

/** All-day events (what OTAs import). No guest names: feeds are readable by anyone with the URL. */
export function serializeIcal(input: { name: string; events: { uid: string; startDate: string; endDate: string; summary: string }[]; now?: Date }): string {
  const now = stamp(input.now ?? new Date());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//FarmFete//Stay CRM//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(input.name)}`,
    ...input.events.flatMap((e) => [
      "BEGIN:VEVENT",
      `UID:${e.uid}`,
      `DTSTAMP:${now}`,
      `DTSTART;VALUE=DATE:${ymd(e.startDate)}`,
      `DTEND;VALUE=DATE:${ymd(e.endDate)}`,
      `SUMMARY:${esc(e.summary)}`,
      "TRANSP:OPAQUE",
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}
