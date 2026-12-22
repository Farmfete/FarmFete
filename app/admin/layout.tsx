import type { Metadata } from "next"; import "./admin.css"; import { dbReady } from "@/lib/db";
export const metadata: Metadata = { title: { absolute: "FarmFete dashboard" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export default function L({ children }: { children: React.ReactNode }) { return dbReady() ? children : <div className="login"><div className="box"><h1 style={{ fontSize: "1.8rem", marginBottom: 12 }}>One step left</h1><p>Connect the Supabase database to this Vercel project, then redeploy. The dashboard opens after that.</p><a className="btn" href="/">Go to the website</a></div></div>; }
