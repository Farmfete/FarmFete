import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { encodeTouch, FIRST_TOUCH, LAST_TOUCH, touchFrom } from "@/lib/attribution";
import { LOCAL_SESSION_COOKIE, localAuthAllowed, verifyLocalSession } from "@/lib/auth/local-mode";

/**
 * Refreshes the Supabase session cookie on every request and does an OPTIMISTIC redirect
 * for signed-out visitors. Real authorization happens in guard() next to the data.
 */
export async function proxy(request: NextRequest) {
  const blocked = crossSite(request);
  if (blocked) return blocked;
  return withAttribution(request, await session(request));
}

/** Endpoints that are called by other systems with their own signature or secret, not by browsers. */
const MACHINE = /^\/api\/(webhooks|cron|ical|health)\b/;

/**
 * CSRF: a state-changing call to our API must come from our own pages. Browsers send Origin on
 * every cross-origin and same-origin POST; a missing Origin falls back to Sec-Fetch-Site / Referer.
 * (Server actions get Next's own Origin check; auth cookies are SameSite=Lax as well.)
 */
export function crossSite(request: NextRequest): NextResponse | null {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return null;
  const path = request.nextUrl.pathname;
  if (!path.startsWith("/api/") || MACHINE.test(path)) return null;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host;
  const allowed = new Set([host, ...(process.env.APP_ORIGINS ?? "").split(",").map((o) => o.trim().replace(/^https?:\/\//, "")).filter(Boolean)]);
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  let ok: boolean;
  if (origin) {
    try { ok = allowed.has(new URL(origin).host); } catch { ok = false; }
  } else if (fetchSite) ok = fetchSite === "same-origin" || fetchSite === "none";
  else {
    const ref = request.headers.get("referer");
    try { ok = !!ref && allowed.has(new URL(ref).host); } catch { ok = false; }
  }
  return ok ? null : NextResponse.json({ error: "Cross-site request refused" }, { status: 403 });
}

/** First touch (kept 90 days) and last touch (30 days) of campaign / referral visits, for enquiries and bookings. */
function withAttribution(request: NextRequest, response: NextResponse) {
  if (request.method !== "GET" || request.nextUrl.pathname.startsWith("/api/")) return response;
  const touch = touchFrom(request.nextUrl, request.headers.get("referer"));
  if (!touch) return response;
  const opts = { path: "/", sameSite: "lax" as const, httpOnly: true, secure: request.nextUrl.protocol === "https:" };
  if (!request.cookies.get(FIRST_TOUCH)) response.cookies.set(FIRST_TOUCH, encodeTouch(touch), { ...opts, maxAge: 90 * 86_400 });
  response.cookies.set(LAST_TOUCH, encodeTouch(touch), { ...opts, maxAge: 30 * 86_400 });
  return response;
}

async function session(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request });
  if (localAuthAllowed()) return gate(request, response, !!(await verifyLocalSession(request.cookies.get(LOCAL_SESSION_COOKIE)?.value)));
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
      },
    },
  });
  const { data } = await supabase.auth.getClaims();
  return gate(request, response, Boolean(data?.claims?.sub));
}

/** Optimistic redirect of signed-out visitors away from staff and guest areas. */
function gate(request: NextRequest, response: NextResponse, signedIn: boolean): NextResponse {
  const path = request.nextUrl.pathname;

  const needsStaff = path.startsWith("/staff") || path.startsWith("/admin") || path.startsWith("/manager");
  const needsGuest = path.startsWith("/guest") && !path.startsWith("/guest/login");
  if (!signedIn && (needsStaff || needsGuest)) {
    const to = request.nextUrl.clone();
    to.pathname = needsStaff ? "/login" : "/guest/login";
    to.searchParams.set("next", path);
    return NextResponse.redirect(to);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|icons/).*)"],
};
