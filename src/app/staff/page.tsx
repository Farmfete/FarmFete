import { redirect } from "next/navigation";
import { guardPage } from "@/lib/access/guard";
import { homeFor } from "@/lib/access/nav";

export default async function StaffHome() {
  const home = await guardPage({ audience: ["staff"] }, async ({ actor }) => homeFor(actor));
  redirect(home);
}
