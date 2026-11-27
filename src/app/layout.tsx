import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// access: shell — html/body only; no data.

// Staff/admin UI faces. Not preloaded: the public site never uses them, so visitors never download them.
const geistSans = localFont({ src: "../../node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2", variable: "--font-geist-sans", weight: "100 900", preload: false, display: "swap" });
const geistMono = localFont({ src: "../../node_modules/geist/dist/fonts/geist-mono/GeistMono-Variable.woff2", variable: "--font-geist-mono", weight: "100 900", preload: false, display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: { default: "FarmFete", template: "%s | FarmFete" },
  openGraph: { siteName: "FarmFete", locale: "en_IN", type: "website" },
  twitter: { card: "summary_large_image" },
  description: "FarmFete farmstay — stays, meals and the farm.",
  applicationName: "FarmFete",
};

export const viewport: Viewport = { themeColor: "#1f5a3d", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
