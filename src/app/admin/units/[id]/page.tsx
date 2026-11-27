import { unitForEdit, CHANNELS } from "@/server/property/units";
import { CHANNEL_LABEL } from "@/server/availability/engine";
import { formatDateTime } from "@/lib/format/dates";
import { ActionButton, ActionForm, Field, Select } from "@/components/forms/form";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { UnitForm } from "../unit-form";
import {
  addAmenityAction, addConnectorAction, disconnectAction, regenerateFeedAction, removePhotoAction, syncNowAction, uploadPhotosAction,
} from "../actions";

// access: unitForEdit (property.manage)
export default async function EditUnit({ params }: PageProps<"/admin/units/[id]">) {
  const { id } = await params;
  const data = await unitForEdit.page(id);
  const u = data.unit!;
  const active = data.connectors.filter((c) => c.isActive);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={u.name} subtitle={u.isActive ? undefined : "Inactive: hidden from guests and can't be held"} />

      <Card><CardContent className="pt-6"><UnitForm data={data} /></CardContent></Card>

      <Card>
        <CardHeader><CardTitle className="text-base">New amenity</CardTitle><CardDescription>Shared by all units.</CardDescription></CardHeader>
        <CardContent>
          <ActionForm action={addAmenityAction} submitLabel="Add amenity" resetOnSuccess className="grid gap-4 sm:grid-cols-2">
            <Field name="name" label="Name" placeholder="e.g. Bathtub" required />
            <Field name="category" label="Group (optional)" placeholder="In-room / Outdoors / Policies" />
          </ActionForm>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Photos</CardTitle>
          <CardDescription>JPG, PNG or WebP, up to 8 MB each. The first photo is the cover.{data.storage === "local" ? " (Stored on this computer while Supabase Storage isn't configured.)" : ""}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {data.photos.length ? (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {data.photos.map((p, i) => (
                <li key={p.id} className="space-y-2">
                  {/* eslint-disable-next-line @next/next/no-img-element -- user uploads from storage */}
                  <img src={p.url} alt={p.alt ?? u.name} className="aspect-[4/3] w-full rounded-md border object-cover" />
                  <div className="flex items-center justify-between gap-2">
                    {i === 0 ? <Badge variant="secondary">Cover</Badge> : <span />}
                    <ActionButton action={removePhotoAction.bind(null, u.id, p.id)} label="Remove" pendingLabel="Removing…" confirm="Remove this photo?" />
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">No photos yet.</p>}
          <ActionForm action={uploadPhotosAction.bind(null, u.id)} submitLabel="Upload" pendingLabel="Uploading…" resetOnSuccess encType="multipart/form-data">
            <Field name="photos" label="Add photos" type="file" accept="image/jpeg,image/png,image/webp" multiple required />
          </ActionForm>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Channel calendars (iCal)</CardTitle>
          <CardDescription>
            Paste this unit&apos;s export link into Airbnb or Booking.com so they see our bookings, and paste their export link below so we see theirs.
            We pull every 15 minutes; their bookings show as blocked with the channel name.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <label htmlFor="export-url" className="text-sm font-medium">Our calendar for {u.name} (give this to channels)</label>
            <Input id="export-url" readOnly value={data.exportUrl ?? ""} className="font-mono text-xs" />
            <p className="text-xs text-muted-foreground">Shows busy nights only, never guest names. {u.kind === "WHOLE_PROPERTY" ? "Includes nights when any cottage is booked." : ""}</p>
            <ActionButton action={regenerateFeedAction.bind(null, u.id)} label="Make a new link" confirm="The current link will stop working. Continue?" />
          </div>

          {active.length ? (
            <ul className="divide-y rounded-md border">
              {active.map((c) => (
                <li key={c.id} className="space-y-2 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{CHANNEL_LABEL[c.channel] ?? c.channel}</span>
                    {c.lastError ? <Badge variant="destructive">Last sync failed</Badge> : c.lastSuccessAt ? <Badge variant="secondary">Synced {formatDateTime(c.lastSuccessAt)}</Badge> : <Badge variant="outline">Not synced yet</Badge>}
                  </div>
                  <p className="break-all font-mono text-xs text-muted-foreground">{c.importUrl}</p>
                  {c.lastError ? <p className="text-xs text-destructive">{c.lastError}</p> : null}
                  {c.lastSuccessAt ? <p className="text-xs text-muted-foreground">{c.lastImportCount ?? 0} booking{c.lastImportCount === 1 ? "" : "s"} in the last import.</p> : null}
                  <div className="space-y-1">
                    <label htmlFor={`exp-${c.id}`} className="text-xs text-muted-foreground">Give {CHANNEL_LABEL[c.channel] ?? c.channel} this link instead (leaves out its own bookings):</label>
                    <Input id={`exp-${c.id}`} readOnly value={c.exportUrl} className="font-mono text-xs" />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <ActionButton action={syncNowAction.bind(null, u.id, c.id)} label="Sync now" pendingLabel="Syncing…" />
                    <ActionButton action={disconnectAction.bind(null, u.id, c.id)} label="Disconnect" danger confirm="Disconnect this calendar? Its imported dates will be released." />
                  </div>
                </li>
              ))}
            </ul>
          ) : null}

          <ActionForm action={addConnectorAction.bind(null, u.id)} submitLabel="Connect calendar" pendingLabel="Connecting…" resetOnSuccess className="grid gap-4 sm:grid-cols-3">
            <Select name="channel" label="Channel" options={CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABEL[c] ?? c }))} />
            <Field name="importUrl" label="Their iCal export link" type="url" placeholder="https://www.airbnb.com/calendar/ical/….ics" className="sm:col-span-2" required />
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
