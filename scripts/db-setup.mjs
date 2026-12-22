// Creates the tables. Usage: DATABASE_URL=... npm run db:setup
import { readFileSync } from "node:fs";
import pg from "pg";
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: /localhost|127\.0\.0\.1|host=\//.test(process.env.DATABASE_URL) ? false : { rejectUnauthorized: false } });
await c.connect(); await c.query(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8")); await c.end();
console.log("Database is ready.");
