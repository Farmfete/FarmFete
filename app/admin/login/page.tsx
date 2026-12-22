import { redirect } from "next/navigation"; import { Entry } from "@/components/entry"; import { one } from "@/lib/db"; import { currentUser } from "@/lib/auth";
export default async function P() { if (await currentUser()) redirect("/admin"); if (!(await one("select 1 from users limit 1"))) redirect("/admin/setup"); return <Entry mode="login" />; }
