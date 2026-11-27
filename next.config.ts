import type { NextConfig } from "next";

const supabaseHost = (() => {
  try { return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname; } catch { return null; }
})();

const origin = (u: string | undefined) => { try { return u ? new URL(u).origin : null; } catch { return null; } };
const supabaseOrigin = origin(process.env.NEXT_PUBLIC_SUPABASE_URL);
/**
 * Content Security Policy for production builds. Razorpay Checkout (script + frames), GA4 and the
 * Meta pixel are the only third parties; Supabase for storage and auth; Sentry for errors.
 * 'unsafe-inline' scripts remain because Next streams inline bootstrap scripts (no nonce with
 * cached pages); everything else is locked to known origins. See docs/SECURITY.md.
 */
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com https://www.googletagmanager.com https://connect.facebook.net",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https:`,
  "font-src 'self' data:",
  `connect-src 'self' ${[supabaseOrigin, origin(process.env.RAZORPAY_API_BASE), "https://api.razorpay.com", "https://lumberjack.razorpay.com", "https://*.google-analytics.com", "https://*.analytics.google.com", "https://www.googletagmanager.com", "https://connect.facebook.net", "https://www.facebook.com", "https://*.ingest.sentry.io", "https://*.ingest.us.sentry.io"].filter(Boolean).join(" ")}`,
  "frame-src https://api.razorpay.com https://checkout.razorpay.com https://www.google.com https://maps.google.com",
  "frame-ancestors 'none'",
  "form-action 'self' https://api.razorpay.com",
  "base-uri 'self'",
  "object-src 'none'",
  "worker-src 'self'",
  "manifest-src 'self'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // camera: ID and bill photos; geolocation: staff attendance geofence
  { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=(), payment=(self \"https://checkout.razorpay.com\" \"https://api.razorpay.com\")" },
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }, { key: "Content-Security-Policy", value: csp }]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // the end-to-end build (local sign-in, fake Razorpay) lives beside the normal one
  distDir: process.env.NEXT_DIST_DIR || ".next",
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // private pages and APIs are never stored by shared caches
      { source: "/(admin|manager|staff|guest|api)/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
    ];
  },
  images: {
    formats: ["image/avif", "image/webp"],
    // uploaded photos: Supabase Storage (public "media" bucket) or /uploads locally
    remotePatterns: supabaseHost ? [{ protocol: "https", hostname: supabaseHost, pathname: "/storage/v1/object/public/**" }, { protocol: "http", hostname: supabaseHost, pathname: "/storage/v1/object/public/**" }] : [],
  },
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // unit photo uploads go through a server action (8 MB per photo, several at once)
    serverActions: { bodySizeLimit: "50mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
