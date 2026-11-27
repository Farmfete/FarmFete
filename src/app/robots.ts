import type { MetadataRoute } from "next";
import { env } from "@/lib/env";

// access: public-static — crawler rules; staff, guest and API routes are never indexed.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/staff", "/guest", "/api/", "/login", "/invite", "/book", "/denied"] }],
    sitemap: `${env.siteUrl()}/sitemap.xml`,
  };
}
