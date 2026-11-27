import { myProfile } from "@/server/me/profile";
import { staffWords } from "@/lib/i18n/server";
import { tellManagerAction } from "@/app/actions/staff";
import { BigForm } from "@/components/staff/client";

// access: myProfile (people.self); posts to tellManager (people.self)
export default async function TellManager({ searchParams }: PageProps<"/staff/tell-manager">) {
  const sp = await searchParams;
  await myProfile.page();
  const { w } = await staffWords();
  const booking = typeof sp.booking === "string" ? sp.booking.toUpperCase() : "";
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{w("ct.tellManager")}{booking ? ` · ${booking}` : ""}</h1>
      <BigForm action={tellManagerAction} submit={w("in.send")} reset>
        <input type="hidden" name="booking" value={booking} />
        <textarea name="text" required className="min-h-36 w-full rounded-xl border-2 bg-card p-3 text-lg" />
      </BigForm>
    </div>
  );
}
