"use client";

import { useState } from "react";
import { Checkbox, Field, Select, TextArea } from "@/components/forms/form";
import { PhotoPicker, type LibraryPhoto } from "@/components/admin/photo-picker";

type Kind = "TEXT" | "IMAGE" | "GALLERY" | "IMAGE_TEXT" | "CTA";
type Section = { kind: Kind; heading: string | null; body: string | null; mediaIds: string[]; ctaLabel: string | null; ctaHref: string | null; imageSide: string; tone: string; isPublished: boolean };

const KINDS: { value: Kind; label: string }[] = [
  { value: "IMAGE_TEXT", label: "Photo with text" },
  { value: "TEXT", label: "Text" },
  { value: "IMAGE", label: "One wide photo" },
  { value: "GALLERY", label: "Photo gallery" },
  { value: "CTA", label: "Button band (call to action)" },
];

export function SectionFields({ section, library }: { section?: Section; library: LibraryPhoto[] }) {
  const [kind, setKind] = useState<Kind>(section?.kind ?? "IMAGE_TEXT");
  const photos = kind !== "TEXT" && kind !== "CTA";
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1.5 text-sm">
          <span className="font-medium">Type</span>
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)} className="w-full rounded-md border bg-background px-2 py-2">
            {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
        </label>
        <Select name="tone" label="Background" defaultValue={section?.tone ?? "light"} options={[{ value: "light", label: "Page background" }, { value: "dark", label: "Dark" }, { value: "brand", label: "Brand colour" }]} />
      </div>
      <Field name="heading" label="Heading" defaultValue={section?.heading ?? ""} maxLength={120} />
      {kind !== "IMAGE" ? <TextArea name="body" label={kind === "GALLERY" ? "Caption (optional)" : "Text"} defaultValue={section?.body ?? ""} rows={kind === "TEXT" ? 6 : 3} hint="Leave a blank line between paragraphs." /> : null}
      {photos ? <PhotoPicker name="media" library={library} value={section?.mediaIds ?? []} single={kind !== "GALLERY"} label={kind === "GALLERY" ? "Photos (two or more)" : "Photo"} /> : null}
      {kind === "IMAGE_TEXT" ? <Select name="imageSide" label="Photo on the" defaultValue={section?.imageSide ?? "left"} options={[{ value: "left", label: "Left" }, { value: "right", label: "Right" }]} /> : <input type="hidden" name="imageSide" value="left" />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field name="ctaLabel" label={kind === "CTA" ? "Button text" : "Button text (optional)"} defaultValue={section?.ctaLabel ?? ""} maxLength={40} placeholder="Check dates" />
        <Field name="ctaHref" label="Button link" defaultValue={section?.ctaHref ?? ""} placeholder="/book or https://…" />
      </div>
      <Checkbox name="isPublished" label="Show on the website" defaultChecked={section?.isPublished ?? true} />
    </>
  );
}
