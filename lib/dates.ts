// Dates are plain "YYYY-MM-DD" strings; "today" is always India time.
export const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
export const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
export const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
export const dow = (d: string) => new Date(d).getUTCDay();
export const nightsBetween = (a: string, b: string) => { const out: string[] = []; for (let d = a; d < b; d = addDays(d, 1)) out.push(d); return out; };
export const monthStart = (d: string) => d.slice(0, 7) + "-01";
export const addMonths = (d: string, n: number) => { const [y, m] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10); };
export const isMonth = (s: unknown): s is string => typeof s === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export const fy = (d: string) => { const y = +d.slice(0, 4), s = +d.slice(5, 7) >= 4 ? y : y - 1; return `${s}-${String(s + 1).slice(2)}`; };
export const niceDate = (d: string, o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) => new Date(d).toLocaleDateString("en-IN", { timeZone: "UTC", ...o });
export const monthName = (d: string) => niceDate(d.slice(0, 7) + "-01", { month: "long", year: "numeric" });
