/**
 * A home's rooms, in whatever shape the home has: a 3BHK villa, a 2BHK with a loft, a dorm, a
 * tent. Stored as JSON on the unit; edited as a list in Admin → Units → the home.
 */
import { z } from "zod";

export const RoomSchema = z.object({
  name: z.string().trim().min(1).max(60), // "Master bedroom", "Loft", "Living room"
  beds: z.string().trim().max(80).default(""), // "1 king", "2 singles + sofa-cum-bed"
  bathroom: z.string().trim().max(60).default(""), // "Attached", "Shared with room 2"
  description: z.string().trim().max(600).default(""),
});
export type Room = z.infer<typeof RoomSchema>;
export const RoomsSchema = z.array(RoomSchema).max(20);

export function roomsOf(raw: unknown): Room[] {
  const r = RoomsSchema.safeParse(raw);
  return r.success ? r.data : [];
}
