/**
 * Template rendering (pure). Templates are plain text with:
 *   {{name}}             a variable (missing → empty, reported in `missing`)
 *   {{#name}}…{{/name}}  shown only when `name` has a value
 *   {{^name}}…{{/name}}  shown only when `name` is empty
 * Email bodies also understand a little markdown: blank line = paragraph, "- " = bullet,
 * **bold**, and [label](https://link). A variable may carry a richer HTML form (tables) for
 * email: { text, html }.
 */

export type VarValue = string | number | null | undefined | { text: string; html: string };
export type Vars = Record<string, VarValue>;

const TOKEN = /\{\{\s*([#^/]?)\s*([a-z0-9_]+)\s*\}\}/gi;

const present = (v: VarValue) => v !== null && v !== undefined && (typeof v === "object" ? v.text.trim() !== "" : String(v).trim() !== "" && v !== 0 && v !== "0");
const asText = (v: VarValue) => (v === null || v === undefined ? "" : typeof v === "object" ? v.text : String(v));

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Resolves sections; leaves {{var}} tokens for the caller to fill (text or HTML). */
function sections(tpl: string, vars: Vars): string {
  let out = tpl;
  // innermost-first, repeated until stable (sections can nest)
  for (let i = 0; i < 10; i++) {
    const next = out.replace(/\{\{\s*([#^])\s*([a-z0-9_]+)\s*\}\}([\s\S]*?)\{\{\s*\/\s*\2\s*\}\}/gi, (_m, kind: string, name: string, inner: string) => {
      const on = present(vars[name]);
      return (kind === "#" ? on : !on) ? inner : "";
    });
    if (next === out) break;
    out = next;
  }
  return out;
}

/** Variable names a template uses (for the editor's "unknown variable" warning). */
export function usedVariables(tpl: string): string[] {
  const names = new Set<string>();
  for (const m of tpl.matchAll(TOKEN)) names.add(m[2].toLowerCase());
  return [...names];
}

/** Plain text (WhatsApp, SMS, in-app, email text part). */
export function renderText(tpl: string, vars: Vars): { text: string; missing: string[] } {
  const missing: string[] = [];
  const text = sections(tpl, vars).replace(TOKEN, (_m, kind: string, name: string) => {
    if (kind) return "";
    const v = vars[name.toLowerCase()];
    if (v === undefined) missing.push(name);
    return asText(v);
  });
  return { text: tidy(text), missing: [...new Set(missing)] };
}

function tidy(s: string) {
  return s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function inline(s: string): string {
  return s
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\)/g, (_m, label: string, href: string) => `<a href="${href}" style="color:#2e5134">${label}</a>`)
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_m, pre: string, url: string) => `${pre}<a href="${url}" style="color:#2e5134">${url}</a>`);
}

/**
 * Email HTML body: escaped text with markdown-lite; variables with an HTML form (tables) are
 * inserted as-is, everything else is escaped. Returns blocks of HTML (one per paragraph).
 */
export function renderHtmlBlocks(tpl: string, vars: Vars): { blocks: string[]; missing: string[] } {
  const missing: string[] = [];
  const raw: string[] = [];
  const src = sections(tpl, vars).replace(TOKEN, (_m, kind: string, name: string) => {
    if (kind) return "";
    const v = vars[name.toLowerCase()];
    if (v === undefined) missing.push(name);
    if (v && typeof v === "object") {
      raw.push(v.html);
      return `\u0000${raw.length - 1}\u0000`;
    }
    return asText(v);
  });
  const blocks = tidy(src).split(/\n\s*\n/).map((para) => {
    const lines = para.split("\n");
    const restore = (h: string) => h.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => raw[Number(i)]);
    if (/^\u0000\d+\u0000$/.test(para.trim())) return restore(para.trim());
    if (lines.every((l) => /^\s*-\s+/.test(l))) {
      return `<ul style="margin:0;padding-left:20px">${lines.map((l) => `<li style="margin:4px 0">${restore(inline(escapeHtml(l.replace(/^\s*-\s+/, ""))))}</li>`).join("")}</ul>`;
    }
    return `<p style="margin:0">${lines.map((l) => restore(inline(escapeHtml(l)))).join("<br/>")}</p>`;
  });
  return { blocks: blocks.filter((b) => b.trim() !== ""), missing: [...new Set(missing)] };
}

/** Positional parameters for an approved WhatsApp template (Meta {{1}}, {{2}}…). Empty values become "-" (Meta rejects blanks). */
export function whatsappParams(paramNames: string[], vars: Vars): string[] {
  return paramNames.map((n) => {
    const t = asText(vars[n]).replace(/\s*\n+\s*/g, " · ").replace(/\s{4,}/g, "   ").trim();
    return (t || "-").slice(0, 1000);
  });
}
