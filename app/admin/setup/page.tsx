import { redirect } from "next/navigation"; import { Entry } from "@/components/entry"; import { one } from "@/lib/db";
export default async function P() { if (await one("select 1 from users limit 1")) redirect("/admin/login"); return <Entry mode="setup" />; }
