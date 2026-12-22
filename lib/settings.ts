import { DEFAULT_CONFIG, type Config } from "./config.ts";
import { DEFAULT_CONTENT, DEFAULT_PHOTOS, type Content, type Photos, type Video } from "./content.ts";
import { dbReady, one, pool, rows, type Db } from "./db.ts";
import type { Rule } from "./pricing.ts";

// Until a database is connected, the public pages show the built-in words and prices.
async function get(key: string, db?: Db) { if (!db && !dbReady()) return {}; return (await one("select value from settings where key=$1", [key], db ?? pool()))?.value ?? {}; }
export const getConfig = async (db?: Db): Promise<Config> => ({ ...DEFAULT_CONFIG, ...(await get("config", db)) });
export const getContent = async (db?: Db): Promise<Content> => ({ ...DEFAULT_CONTENT, ...(await get("content", db)) });
export const getPhotos = async (): Promise<Photos> => ({ ...DEFAULT_PHOTOS, ...(await get("photos")) });
export const getVideo = async (): Promise<Video> => ({ id: "", parts: 0, ...(await get("video")) });
export const getRules = (db: Db = pool()) => rows<Rule>("select id,name,date_from,date_to,home,kind,level,value from price_rules order by id desc", [], db);
export const save = (key: string, value: unknown, db: Db = pool()) =>
  db.query("insert into settings(key,value) values($1,$2) on conflict(key) do update set value=settings.value || excluded.value, updated_at=now()", [key, JSON.stringify(value)]);
