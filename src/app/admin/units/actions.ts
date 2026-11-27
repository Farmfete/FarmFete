"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { checked, fields, runForm, type FormState } from "@/lib/forms";
import { runConnectorSync } from "@/jobs/availability";
import {
  addAmenity, addConnector, authoriseConnectorSync, disconnectConnector, regenerateUnitFeed, removeUnitPhoto, saveUnit, uploadUnitPhotos,
} from "@/server/property/units";

// Owner-only: every op below is guarded by property.manage.

export async function saveUnitAction(id: string | null, _p: FormState, f: FormData): Promise<FormState> {
  const v = fields(f, "name", "kind", "parentUnitId", "maxOccupancy", "baseOccupancy", "bedrooms", "bedCount", "bedConfig", "shortDesc", "description", "bhkLabel", "headline", "priceLabel");
  const names = f.getAll("roomName").map(String), beds = f.getAll("roomBeds").map(String), baths = f.getAll("roomBath").map(String), descs = f.getAll("roomDesc").map(String);
  const rooms = f.has("roomsEditor") ? names.map((name, i) => ({ name: name.trim(), beds: beds[i] ?? "", bathroom: baths[i] ?? "", description: descs[i] ?? "" })).filter((r) => r.name) : undefined;
  let newId: string | undefined;
  const state = await runForm(
    () => saveUnit.action({
      ...v, id: id ?? undefined, kind: v.kind as "COTTAGE", rooms,
      amenityIds: f.getAll("amenityIds").map(String),
      isActive: checked(f, "isActive"), sellOnline: checked(f, "sellOnline"), instantBook: checked(f, "instantBook"),
    }),
    "Unit saved.",
    (r) => { newId = r?.id; updateTag("site"); revalidatePath("/admin/units");
  revalidatePath("/admin/calendar"); },
  );
  if (!id && newId) redirect(`/admin/units/${newId}`);
  if (id) revalidatePath(`/admin/units/${id}`);
  return state;
}

export async function addAmenityAction(_p: FormState, f: FormData): Promise<FormState> {
  return runForm(() => addAmenity.action(fields(f, "name", "category")), "Amenity added. Tick it on the unit and save.", () => { updateTag("site"); revalidatePath("/admin/units", "layout"); });
}

export async function uploadPhotosAction(unitId: string, _p: FormState, f: FormData): Promise<FormState> {
  const files = f.getAll("photos").filter((x): x is File => x instanceof File);
  return runForm(() => uploadUnitPhotos.action(unitId, files), "Photos uploaded.", () => revalidatePath(`/admin/units/${unitId}`));
}

export async function removePhotoAction(unitId: string, mediaId: string, _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => removeUnitPhoto.action(mediaId), "Photo removed.", () => revalidatePath(`/admin/units/${unitId}`));
}

export async function addConnectorAction(unitId: string, _p: FormState, f: FormData): Promise<FormState> {
  const v = fields(f, "channel", "importUrl");
  let connectorId: string | undefined;
  const state = await runForm(() => addConnector.action({ unitId, channel: v.channel as "AIRBNB", importUrl: v.importUrl }), "Calendar connected.", (c) => { connectorId = c.id; });
  if (connectorId) {
    // First import straight away so the owner sees the result; failures show on the connector.
    await runConnectorSync(connectorId);
    revalidatePath(`/admin/units/${unitId}`);
  }
  return state;
}

export async function syncNowAction(unitId: string, connectorId: string, _p: FormState, _f: FormData): Promise<FormState> {
  const auth = await authoriseConnectorSync.action(connectorId);
  if (!auth.ok) return { error: auth.error };
  const r = await runConnectorSync(auth.data);
  revalidatePath(`/admin/units/${unitId}`);
  updateTag("site");
  revalidatePath("/admin/calendar");
  if (r.error) return { error: `Sync failed: ${r.error}` };
  return { ok: true, message: `Synced: ${r.imported} new, ${r.updated} updated, ${r.cancelled} cancelled${r.conflicts ? `, ${r.conflicts} clashing with our bookings` : ""}.` };
}

export async function disconnectAction(unitId: string, connectorId: string, _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => disconnectConnector.action(connectorId), "Disconnected; its imported dates were released.", () => {
    revalidatePath(`/admin/units/${unitId}`);
    updateTag("site");
  revalidatePath("/admin/calendar");
  });
}

export async function regenerateFeedAction(unitId: string, _p: FormState, _f: FormData): Promise<FormState> {
  return runForm(() => regenerateUnitFeed.action(unitId), "New link created. Update it on every channel.", () => revalidatePath(`/admin/units/${unitId}`));
}
