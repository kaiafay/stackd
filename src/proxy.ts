import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";

// Simple in-memory rate limiter for public profile pages.
// Applies to unauthenticated public profile requests. Authenticated users are
// skipped as a UX heuristic to avoid 429ing logged-in dashboard previews.
// Note: in-memory only; not shared across instances. Replace with a
// distributed store (e.g. Upstash Redis) for multi-instance deployments.
const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute
const RATE_LIMIT_MAX = 30; // requests per window per IP
const rateLimitMap = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const active = (rateLimitMap.get(ip) ?? []).filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS,
  );
  active.push(now);
  rateLimitMap.set(ip, active);

  // Occasionally sweep all entries to prevent unbounded map growth across
  // many distinct IPs. Runs on ~1% of requests to amortize cost.
  if (Math.random() < 0.01) {
    for (const [key, ts] of rateLimitMap) {
      if (ts.every((t) => now - t >= RATE_LIMIT_WINDOW_MS)) {
        rateLimitMap.delete(key);
      }
    }
  }

  return active.length > RATE_LIMIT_MAX;
}

// Matches single-segment paths that could be username routes.
// Tightened to [a-zA-Z0-9] so unknown top-level routes (e.g. /pricing)
// are not counted as profile traffic unless they fit the username charset.
const PROFILE_ROUTE_RE = /^\/[a-zA-Z0-9]+$/;

// Known single-segment app routes that are not profile pages.
const NON_PROFILE_ROUTES = new Set(["/login", "/dashboard", "/onboarding"]);

const isProtectedAppRoute = createRouteMatcher([
  "/dashboard(.*)",
  "/onboarding(.*)",
]);

function isProfileRoute(request: NextRequest): boolean {
  const { pathname } = request.nextUrl;
  return PROFILE_ROUTE_RE.test(pathname) && !NON_PROFILE_ROUTES.has(pathname);
}

export const proxy = clerkMiddleware(async (auth, request) => {
  const authObject = await auth();

  // Rate-limit requests to /<username> routes.
  if (isProfileRoute(request) && !authObject.userId) {
    // Prefer the first hop from x-forwarded-for; fall back to a shared
    // "unknown" bucket (stricter but unfair under NAT — acceptable for now).
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      "unknown";
    if (isRateLimited(ip)) {
      return new NextResponse("Too Many Requests", {
        status: 429,
        headers: { "Retry-After": "60" },
      });
    }
  }

  if (isProtectedAppRoute(request)) {
    await auth.protect();
  }

  return NextResponse.next({ request });
});

export const config = {
  matcher: [
    "/((?!_next|.*\\..*).*)",
    "/api/:path*",
  ],
};
