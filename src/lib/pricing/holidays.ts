/**
 * Indian holidays 2026–2027, pre-loaded as editable seasons (layer 3).
 *
 * Dates come from the central government (DoPT) gazetted holiday lists for 2026 and 2027.
 * Moon-dependent festivals can move by a day, and some panchangs put Holi 2027 on 22 March
 * instead of 23 March, so every entry stays editable on /admin/pricing/seasons.
 *
 * Each range is the NIGHTS guests stay: startDate = first night, endDate = the morning after the
 * last night (exclusive). The uplifts are PLACEHOLDERS until the owner sets them.
 */
export type HolidaySeason = {
  key: string; // stable id: re-loading never duplicates
  name: string;
  kind: "LONG_WEEKEND" | "FESTIVAL";
  startDate: string;
  endDate: string;
  adjustBp: number;
  minNights: number | null;
  note: string;
};

const LW = 1500; // long weekend +15% (placeholder)
const lw = (key: string, name: string, startDate: string, endDate: string, note: string): HolidaySeason => ({
  key, name, kind: "LONG_WEEKEND", startDate, endDate, adjustBp: LW, minNights: 2, note,
});

export const INDIAN_HOLIDAYS_2026_2027: HolidaySeason[] = [
  // ── 2026 ──
  lw("2026-republic-day", "Republic Day long weekend", "2026-01-24", "2026-01-26", "Republic Day Mon 26 Jan"),
  { key: "2026-holi", name: "Holi", kind: "FESTIVAL", startDate: "2026-03-03", endDate: "2026-03-05", adjustBp: 1500, minNights: null, note: "Holika Dahan Tue 3 Mar, Holi Wed 4 Mar" },
  lw("2026-good-friday", "Good Friday long weekend", "2026-04-03", "2026-04-05", "Good Friday 3 Apr"),
  lw("2026-buddha-purnima", "Buddha Purnima long weekend", "2026-05-01", "2026-05-03", "Buddha Purnima Fri 1 May"),
  lw("2026-janmashtami", "Janmashtami long weekend", "2026-09-04", "2026-09-06", "Janmashtami Fri 4 Sep"),
  lw("2026-gandhi-jayanti", "Gandhi Jayanti long weekend", "2026-10-02", "2026-10-04", "Gandhi Jayanti Fri 2 Oct"),
  { key: "2026-diwali", name: "Diwali", kind: "FESTIVAL", startDate: "2026-11-06", endDate: "2026-11-11", adjustBp: 2500, minNights: 2, note: "Dhanteras to Bhai Dooj; Diwali Sun 8 Nov" },
  { key: "2026-christmas-new-year", name: "Christmas–New Year", kind: "FESTIVAL", startDate: "2026-12-24", endDate: "2027-01-02", adjustBp: 3000, minNights: 2, note: "Christmas Fri 25 Dec to New Year's Day" },
  // ── 2027 ──
  lw("2027-republic-day", "Republic Day long weekend", "2027-01-23", "2027-01-26", "Republic Day Tue 26 Jan; Monday is the bridge day"),
  { key: "2027-holi", name: "Holi", kind: "FESTIVAL", startDate: "2027-03-22", endDate: "2027-03-24", adjustBp: 1500, minNights: null, note: "DoPT: Holi Tue 23 Mar (some panchangs: Mon 22 Mar)" },
  lw("2027-good-friday", "Good Friday long weekend", "2027-03-26", "2027-03-28", "Good Friday 26 Mar"),
  lw("2027-mahavir-jayanti", "Mahavir Jayanti long weekend", "2027-04-17", "2027-04-19", "Mahavir Jayanti Mon 19 Apr"),
  { key: "2027-diwali", name: "Diwali", kind: "FESTIVAL", startDate: "2027-10-27", endDate: "2027-11-01", adjustBp: 2500, minNights: 2, note: "Dhanteras to Bhai Dooj; Diwali Fri 29 Oct" },
  { key: "2027-christmas-new-year", name: "Christmas–New Year", kind: "FESTIVAL", startDate: "2027-12-24", endDate: "2028-01-02", adjustBp: 3000, minNights: 2, note: "Christmas Sat 25 Dec to New Year's Day" },
];
