/**
 * Expands prisma/schema.dsl.prisma into prisma/schema.prisma.
 *
 * DSL on top of plain Prisma:
 *   model Foo @org    tenant table scoped to an organisation; gets an optional propertyId dimension
 *   model Foo @prop   tenant table scoped to a property (required propertyId)
 *   model Foo @noprop with @org: structural table, no propertyId (LegalEntity, Property, Role, Membership)
 *   model Foo @noid   no auto id column
 *   field Target  @ref(a, b[, cascade][, back=name])  relation; back-relation generated on Target
 *   field Target? @ref1(...)                            one-to-one; adds @@unique(fields)
 *
 * Auto-added to tenant models: id, organizationId, propertyId (+ relation to Property),
 * createdAt, updatedAt, and a @@unique on every (key, id) pair another model references.
 *
 * Usage: npx tsx tools/gen-schema.ts [--check]
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "..");
const SRC = path.join(root, "prisma/schema.dsl.prisma");
const OUT = path.join(root, "prisma/schema.prisma");

type Rel = {
  src: string;
  field: string;
  target: string;
  fields: string[];
  oneToOne: boolean;
  back?: string;
  name: string;
};
type Model = {
  flags: string[];
  lines: string[];
  fields: string[];
  attrs: string[];
  extra: string[];
  back: string[];
  uniques: Set<string>;
  trail: string;
};

const plural = (w: string) =>
  /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ies" : /(s|x|ch|sh)$/.test(w) ? w + "es" : w + "s";
const lc = (w: string) => w[0].toLowerCase() + w.slice(1);
const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
const key = (cols: string[]) => cols.join(",");

export function generate(src: string): string {
  const blocks = src.split(/^(?=model |enum |generator |datasource )/m);
  const header: string[] = [];
  const models = new Map<string, Model>();
  const order: string[] = [];

  for (const b of blocks) {
    if (!b.startsWith("model ")) {
      header.push(b);
      continue;
    }
    const m = b.match(/^model (\w+)((?:[ \t]+@\w+)*)\s*\{([\s\S]*)\}([\s\S]*)$/);
    if (!m) throw new Error(`cannot parse block: ${b.slice(0, 60)}`);
    const [, name, flags, body, trail] = m;
    models.set(name, {
      flags: flags.trim().split(/\s+/).filter(Boolean),
      lines: body.replace(/^\n+|\n+$/g, "").split("\n"),
      fields: [],
      attrs: [],
      extra: [],
      back: [],
      uniques: new Set(),
      trail: trail.trim(),
    });
    order.push(name);
  }

  const rels: Rel[] = [];
  const relationLine = (r: Rel, optional: boolean, ondel: string, rest = "") => {
    const refs = r.fields.length === 2 ? [r.fields[0], "id"] : ["id"];
    return `  ${r.field} ${r.target}${optional ? "?" : ""} @relation("${r.name}", fields: [${r.fields.join(", ")}], references: [${refs.join(", ")}], onDelete: ${ondel})${rest}`;
  };

  // 1. user-declared relations
  for (const name of order) {
    const m = models.get(name)!;
    m.lines = m.lines.map((line) => {
      const mm = line.match(/^(\s*)(\w+)\s+(\w+)(\??)\s+@(ref1?)\(([^)]*)\)(.*)$/);
      if (!mm) return line;
      const [, , field, target, opt, kind, args, rest] = mm;
      let back: string | undefined;
      let ondel = "Restrict";
      const fields: string[] = [];
      for (const p of args.split(",").map((s) => s.trim()).filter(Boolean)) {
        if (p === "cascade") ondel = "Cascade";
        else if (p.startsWith("back=")) back = p.slice(5);
        else fields.push(p);
      }
      if (!(fields.length === 1 || (fields.length === 2 && ["organizationId", "propertyId"].includes(fields[0]))))
        throw new Error(`bad @ref on ${name}.${field}: ${fields}`);
      if (!models.has(target)) throw new Error(`unknown target ${target} on ${name}.${field}`);
      const r: Rel = { src: name, field, target, fields, oneToOne: kind === "ref1", back, name: `${name}_${field}` };
      rels.push(r);
      if (r.oneToOne) m.uniques.add(key(fields));
      return relationLine(r, opt === "?", ondel, rest);
    });
  }

  // 2. tenant columns and root relations
  const declaredFields = (m: Model) =>
    new Set(m.lines.map((l) => l.match(/^\s*(\w+)\s/)?.[1]).filter((x): x is string => !!x && !x.startsWith("@@")));
  for (const name of order) {
    const m = models.get(name)!;
    const f = m.flags;
    const declared = declaredFields(m);
    const pre: string[] = [];
    const extraLines: string[] = [];
    if (!f.includes("@noid") && !declared.has("id")) pre.push("  id String @id @default(uuid()) @db.Uuid");
    const isOrg = f.includes("@org");
    const isProp = f.includes("@prop");
    if (isOrg || isProp) {
      pre.push("  organizationId String @db.Uuid");
      if (isProp) {
        pre.push("  propertyId String @db.Uuid");
        const r: Rel = { src: name, field: "property", target: "Property", fields: ["organizationId", "propertyId"], oneToOne: false, name: `${name}_property` };
        rels.push(r);
        pre.push(relationLine(r, false, "Restrict"));
        m.extra.push("  @@index([propertyId])");
      } else {
        const r: Rel = { src: name, field: "organization", target: "Organization", fields: ["organizationId"], oneToOne: false, name: `${name}_organization` };
        rels.push(r);
        pre.push(relationLine(r, false, "Restrict"));
        m.extra.push("  @@index([organizationId])");
        if (!f.includes("@noprop")) {
          // optional property dimension (null = shared across the organisation)
          const declaredLine = m.lines.find((l) => /^\s*propertyId\s/.test(l));
          const required = declaredLine ? !/String\?/.test(declaredLine) : false;
          if (!declaredLine) extraLines.push("  propertyId String? @db.Uuid // property dimension; null = shared");
          const r2: Rel = { src: name, field: "property", target: "Property", fields: ["organizationId", "propertyId"], oneToOne: false, name: `${name}_property` };
          rels.push(r2);
          extraLines.push(relationLine(r2, !required, "Restrict"));
          m.extra.push("  @@index([organizationId, propertyId])");
        }
      }
    }
    const post: string[] = [];
    if (!f.includes("@noid")) {
      if (!declared.has("createdAt")) post.push("  createdAt DateTime @default(now())");
      if (!declared.has("updatedAt")) post.push("  updatedAt DateTime @updatedAt");
    }
    const fieldLines = m.lines.filter((l) => !l.trim().startsWith("@@"));
    m.attrs = m.lines.filter((l) => l.trim().startsWith("@@"));
    m.fields = [...pre, ...fieldLines, ...extraLines, ...post];
  }

  // 3. composite uniques needed by references
  for (const r of rels) {
    if (r.fields.length === 2) models.get(r.target)!.uniques.add(key([r.fields[0], "id"]));
  }

  // 4. back relations
  const count = new Map<string, number>();
  for (const r of rels) count.set(`${r.src}>${r.target}`, (count.get(`${r.src}>${r.target}`) ?? 0) + 1);
  const used = new Map<string, Set<string>>();
  for (const n of order) used.set(n, declaredFields(models.get(n)!));
  for (const n of order) for (const l of models.get(n)!.fields) { const k = l.match(/^\s*(\w+)\s/)?.[1]; if (k) used.get(n)!.add(k); }
  for (const r of rels) {
    let b: string;
    if (r.back) b = r.back;
    else if (count.get(`${r.src}>${r.target}`) === 1) b = r.oneToOne ? lc(r.src) : plural(lc(r.src));
    else b = r.oneToOne ? lc(r.src) + cap(r.field) : plural(lc(r.src) + cap(r.field));
    const u = used.get(r.target)!;
    if (u.has(b)) b = b + "Of" + cap(r.field);
    u.add(b);
    models.get(r.target)!.back.push(`  ${b} ${r.src}${r.oneToOne ? "?" : "[]"} @relation("${r.name}")`);
  }

  // 5. emit
  const out: string[] = header.map((h) => h.trimEnd() + "\n");
  for (const n of order) {
    const m = models.get(n)!;
    out.push(`model ${n} {`, ...m.fields, ...m.back, "");
    const existing = m.attrs.join(" ");
    const uniqueSigs = [...m.uniques].filter((u) => u !== "id").map((u) => `@@unique([${u.split(",").join(", ")}])`);
    for (const sig of uniqueSigs.sort()) if (!existing.includes(sig)) out.push("  " + sig);
    out.push(...m.attrs);
    const allKeys = existing + " " + uniqueSigs.join(" ");
    for (const e of m.extra) {
      const cols = e.match(/\[([^\]]+)\]/)![1].replace(/\s/g, "");
      if (existing.includes(e.trim())) continue;
      // skip if an existing unique/index already starts with these columns
      const prefixRe = new RegExp(`\\(\\[${cols.split(",").join(",\\s*")}[,\\]]`);
      if (prefixRe.test(allKeys)) continue;
      out.push(e);
    }
    out.push("}\n");
    if (m.trail) out.push(m.trail + "\n");
  }
  return out.join("\n");
}

if (require.main === module) {
  const generated = generate(readFileSync(SRC, "utf8"));
  if (process.argv.includes("--check")) {
    // compare ignoring whitespace (prisma format re-aligns columns)
    const norm = (s: string) => s.replace(/\s+/g, " ").trim();
    const current = readFileSync(OUT, "utf8");
    if (norm(current) !== norm(format(generated))) {
      console.error("prisma/schema.prisma is stale: run `npm run db:schema`");
      process.exit(1);
    }
    console.log("schema.prisma is up to date");
  } else {
    writeFileSync(OUT, format(generated));
    console.log(`wrote ${path.relative(root, OUT)}`);
  }
}

/** Format with Prisma's own WASM formatter so output matches `prisma format`. */
function format(schema: string): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const wasm = require("@prisma/prisma-schema-wasm");
  const res = JSON.parse(
    wasm.format(
      JSON.stringify([["schema.prisma", schema]]),
      JSON.stringify({ textDocument: { uri: "file:/schema.prisma" }, options: { tabSize: 2, insertSpaces: true } }),
    ),
  );
  return Array.isArray(res) ? res[0][1] : res;
}
