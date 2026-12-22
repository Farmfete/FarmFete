import pg from "pg";
pg.types.setTypeParser(1082, (v) => v); // date -> "YYYY-MM-DD"
pg.types.setTypeParser(20, Number); // bigint
pg.types.setTypeParser(1700, Number); // numeric

/** Supabase's Vercel integration fills in POSTGRES_URL by itself; DATABASE_URL wins if both are set. */
const dbUrl = () => (process.env.DATABASE_URL || process.env.POSTGRES_URL || "").split("?")[0];
export const dbReady = () => !!dbUrl();

const g = globalThis as unknown as { ffPool?: pg.Pool };
export function pool() {
  if (!g.ffPool) {
    const url = dbUrl();
    if (!url) throw new Error("The database is not connected");
    const local = /localhost|127\.0\.0\.1|host=\//.test(url);
    g.ffPool = new pg.Pool({ connectionString: url, max: 5, ssl: local ? false : { rejectUnauthorized: false } });
  }
  return g.ffPool;
}
export type Db = { query: (sql: string, args?: unknown[]) => Promise<pg.QueryResult<any>> };
export async function rows<T = any>(sql: string, args: unknown[] = [], db: Db = pool()): Promise<T[]> { return (await db.query(sql, args)).rows; }
export async function one<T = any>(sql: string, args: unknown[] = [], db: Db = pool()): Promise<T | undefined> { return (await db.query(sql, args)).rows[0]; }
export async function tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try { await c.query("begin"); const r = await fn(c); await c.query("commit"); return r; }
  catch (e) { await c.query("rollback").catch(() => {}); throw e; }
  finally { c.release(); }
}
