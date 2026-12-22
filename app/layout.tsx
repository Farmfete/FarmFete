import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL ?? "https://farmfete.in"),
  title: { default: "FarmFete, a private lakeside farmstay near Raipur", template: "%s | FarmFete" },
  description: "A private 2-acre lakeside farmstay beside Kurud Dam, 20 minutes from Raipur. Two villas, four pools, five gardens and vegetarian meals. Check live dates and book online.",
  openGraph: { siteName: "FarmFete", locale: "en_IN", type: "website" },
};
export const viewport: Viewport = { themeColor: "#2D4A2B" };
export default function Root({ children }: { children: React.ReactNode }) { return <html lang="en-IN"><body>{children}</body></html>; }
