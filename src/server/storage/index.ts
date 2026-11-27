/**
 * File storage for photos (and later bills, ID documents). Supabase Storage in normal use;
 * a local-disk adapter when Supabase isn't configured (development without Docker), and an
 * in-memory adapter for tests.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

export interface Storage {
  readonly kind: "supabase" | "local" | "memory";
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  remove(key: string): Promise<void>;
  publicUrl(key: string): string;
  /** Private files (guest ID documents): never served publicly; staff read them through a signed, audited route. */
  putPrivate(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  getPrivate(key: string): Promise<Uint8Array | null>;
  removePrivate(key: string): Promise<void>;
  /** A short-lived link to a private file (Supabase signed URL; locally an HMAC-signed /api/files link). */
  signedPrivateUrl(key: string, ttlSeconds: number): Promise<string>;
}

const fileSecret = () => process.env.FILE_URL_SECRET || process.env.NOTIFY_SIGNING_SECRET || process.env.CRON_SECRET || "";
/** Local signed links: /api/files?k=<key>&e=<expiry>&s=<hmac>. */
export function localSignedUrl(key: string, ttlSeconds: number, now = Date.now()) {
  const e = Math.floor(now / 1000) + ttlSeconds;
  const sig = createHmac("sha256", fileSecret()).update(`${key}|${e}`).digest("base64url");
  return `/api/files?${new URLSearchParams({ k: key, e: String(e), s: sig })}`;
}
export function verifyLocalSignedUrl(k: string, e: string, s: string, now = Date.now()) {
  if (!fileSecret() || !k || !/^\d+$/.test(e) || Number(e) < now / 1000) return false;
  const want = createHmac("sha256", fileSecret()).update(`${k}|${e}`).digest("base64url");
  return want.length === s.length && timingSafeEqual(Buffer.from(want), Buffer.from(s));
}

export const PUBLIC_BUCKET = "media";
export const PRIVATE_BUCKET = "private";

export function supabaseStorage(): Storage {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const sb = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  return {
    kind: "supabase",
    async put(key, bytes, contentType) {
      const { error } = await sb.storage.from(PUBLIC_BUCKET).upload(key, bytes, { contentType, upsert: false });
      if (error) throw new Error(`upload failed: ${error.message}`);
    },
    async remove(key) {
      await sb.storage.from(PUBLIC_BUCKET).remove([key]);
    },
    publicUrl: (key) => sb.storage.from(PUBLIC_BUCKET).getPublicUrl(key).data.publicUrl,
    async putPrivate(key, bytes, contentType) {
      const { error } = await sb.storage.from(PRIVATE_BUCKET).upload(key, bytes, { contentType, upsert: false });
      if (error) throw new Error(`upload failed: ${error.message}`);
    },
    async getPrivate(key) {
      const { data } = await sb.storage.from(PRIVATE_BUCKET).download(key);
      return data ? new Uint8Array(await data.arrayBuffer()) : null;
    },
    async removePrivate(key) {
      const { error } = await sb.storage.from(PRIVATE_BUCKET).remove([key]);
      if (error) throw new Error(`delete failed: ${error.message}`);
    },
    async signedPrivateUrl(key, ttl) {
      const { data, error } = await sb.storage.from(PRIVATE_BUCKET).createSignedUrl(key, ttl);
      if (error || !data) throw new Error(`signing failed: ${error?.message}`);
      return data.signedUrl;
    },
  };
}

/** Private files on local disk live OUTSIDE public/ (LOCAL_PRIVATE_DIR), so Next never serves them. */
function privateFile(key: string) {
  if (key.includes("..")) throw new Error("bad storage key");
  return path.resolve(process.env.LOCAL_PRIVATE_DIR || ".data/private", key);
}

/** Local fallback while Supabase Storage isn't configured. LOCAL_UPLOADS_DIR is resolved at runtime (not traced by the bundler). */
export function localStorage(dir: string = process.env.LOCAL_UPLOADS_DIR || "public/uploads"): Storage {
  const within = (key: string) => {
    if (key.includes("..")) throw new Error("bad storage key");
    return path.resolve(dir, key);
  };
  return {
    kind: "local",
    async put(key, bytes) {
      const file = within(key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, bytes);
    },
    async remove(key) {
      await unlink(within(key)).catch(() => {});
    },
    publicUrl: (key) => `/uploads/${key}`,
    async putPrivate(key, bytes) {
      const file = privateFile(key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, bytes);
    },
    async getPrivate(key) {
      return readFile(privateFile(key)).then((b) => new Uint8Array(b)).catch(() => null);
    },
    async removePrivate(key) {
      await unlink(privateFile(key)).catch(() => {});
    },
    signedPrivateUrl: async (key, ttl) => localSignedUrl(key, ttl),
  };
}

export function memoryStorage(): Storage & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    kind: "memory",
    files,
    async put(key, bytes) {
      files.set(key, bytes);
    },
    async remove(key) {
      files.delete(key);
    },
    publicUrl: (key) => `memory://${key}`,
    async putPrivate(key, bytes) {
      files.set(`private:${key}`, bytes);
    },
    async getPrivate(key) {
      return files.get(`private:${key}`) ?? null;
    },
    async removePrivate(key) {
      files.delete(`private:${key}`);
    },
    signedPrivateUrl: async (key, ttl) => localSignedUrl(key, ttl),
  };
}

export function defaultStorage(): Storage {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return process.env.NEXT_PUBLIC_SUPABASE_URL && key && key !== "local-placeholder" ? supabaseStorage() : localStorage();
}

export const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
