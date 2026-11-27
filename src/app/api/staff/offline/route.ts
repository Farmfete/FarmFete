import { offlineSnapshot } from "@/server/staff/offline";

/** Today's work for this staff member, saved on the phone for offline reading (guarded: people.self). */
export async function GET() {
  return offlineSnapshot.route((s) => Response.json(s, { headers: { "cache-control": "private, no-store" } }));
}
