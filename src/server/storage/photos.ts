import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Db } from "@/lib/db/scoped";
import { InvalidRequest } from "@/server/availability/engine";
import { IMAGE_TYPES, MAX_IMAGE_BYTES, type Storage } from "./index";

export type StoredPhoto = { key: string; mime: string; bytes: number; sha256: string };

/**
 * Photos taken on a staff phone (ID, damage, bills, incidents) go to PRIVATE storage first
 * (network, outside the transaction); `photoAssets` then records them. Empty file inputs are
 * skipped. Cheap phones send big JPEGs, so the limit is the general 8 MB.
 */
export async function storePhotos(storage: Storage, files: (File | null | undefined)[], prefix: string, opts: { allowPdf?: boolean; max?: number } = {}): Promise<StoredPhoto[]> {
  const out: StoredPhoto[] = [];
  const list = files.filter((f): f is File => !!f && f.size > 0);
  if (list.length > (opts.max ?? 6)) throw new InvalidRequest(`Up to ${opts.max ?? 6} photos at a time`);
  for (const f of list) {
    const ext = IMAGE_TYPES[f.type] ?? (opts.allowPdf && f.type === "application/pdf" ? "pdf" : null);
    if (!ext) throw new InvalidRequest(`${f.name || "That file"}: take a photo (JPG, PNG or WebP)${opts.allowPdf ? " or attach a PDF" : ""}`);
    if (f.size > MAX_IMAGE_BYTES) throw new InvalidRequest(`${f.name || "That photo"} is over 8 MB`);
    const bytes = new Uint8Array(await f.arrayBuffer());
    const key = `${prefix}/${randomUUID()}.${ext}`;
    await storage.putPrivate(key, bytes, f.type);
    out.push({ key, mime: f.type, bytes: f.size, sha256: createHash("sha256").update(bytes).digest("hex") });
  }
  return out;
}

export async function photoAssets(db: Db, base: { organizationId: string; propertyId: string; membershipId: string | null; deleteDueAt?: Date | null }, photos: StoredPhoto[]): Promise<string[]> {
  const ids: string[] = [];
  for (const p of photos) {
    const m = await db.mediaAsset.create({
      data: {
        organizationId: base.organizationId, propertyId: base.propertyId, kind: p.mime === "application/pdf" ? "DOCUMENT" : "IMAGE", storageKey: p.key, isPrivate: true,
        mimeType: p.mime, bytes: p.bytes, sha256: p.sha256, uploadedByMembershipId: base.membershipId, capturedAt: new Date(), deleteDueAt: base.deleteDueAt ?? null,
      },
      select: { id: true },
    });
    ids.push(m.id);
  }
  return ids;
}
