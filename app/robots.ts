import type { MetadataRoute } from "next";
export default function robots(): MetadataRoute.Robots { return { rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/booking", "/api"] }, sitemap: "https://farmfete.in/sitemap.xml" }; }
