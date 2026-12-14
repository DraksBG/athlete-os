import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

// Middleware-level auth gate. Per pre-Phase-4 design review item #5:
//   - Bypass `/api/ingest/**` (already bearer-authed in Phase 2).
//   - Bypass `/api/auth/**` (Better Auth's own routes).
//   - Bypass `/sign-in` (the unauthenticated sign-in page).
//   - All other routes require a session cookie or redirect to /sign-in.
//
// The cookie check is fast (no DB roundtrip). Server actions and RSC reads
// must still call `getSession()` to validate the cookie against the DB —
// the cookie alone is a routing optimization, not the source of truth.

const PUBLIC_PREFIXES = ["/api/ingest", "/api/auth", "/sign-in", "/_next", "/favicon"];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function middleware(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const sessionCookie = getSessionCookie(request);
  if (!sessionCookie) {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
