import "server-only";
import { cookies } from "next/headers";
import { currentActor } from "@/lib/access/guard";
import { LANG_COOKIE, t, type Lang } from "./staff";

/** The staff member's screen language: their choice (cookie), else Hindi for caretaker and kitchen. */
export async function staffLang(): Promise<Lang> {
  const c = (await cookies()).get(LANG_COOKIE)?.value;
  if (c === "hi" || c === "en") return c;
  const a = await currentActor();
  if (a.kind === "staff" && (a.baseRole === "HOUSEKEEPING" || a.baseRole === "KITCHEN")) return "hi";
  return "en";
}

export async function staffWords() {
  const lang = await staffLang();
  return { lang, w: t(lang) };
}
