import { auth } from "@/server/auth";
import { isOwnerEmail, normalizeEmail } from "@/server/auth/owner-allowlist";

// Better Auth's universal request handler. Mounted at /api/auth/* so the
// magic-link sign-in flow, session fetch, sign-out, etc. all dispatch here.
//
// Production guard: refuse to serve auth requests if the deploy is missing
// `BETTER_AUTH_SECRET`. Validating at request time (not module init) avoids
// blocking `next build` when the env isn't loaded yet.
//
// Per post-Phase-4 review: the route is a direct entrypoint anyone
// can POST to, so the action-layer owner check on /sign-in is NOT enough.
// We intercept POST /api/auth/sign-in/magic-link here and reject non-owner
// emails with 403 BEFORE any verification row gets created.

const SIGN_IN_MAGIC_LINK_PATH = "/api/auth/sign-in/magic-link";

function assertProductionSecret(): void {
  if (
    process.env.NODE_ENV === "production" &&
    !process.env.BETTER_AUTH_SECRET
  ) {
    throw new Error("BETTER_AUTH_SECRET must be set in production");
  }
}

async function intercept(request: Request): Promise<Response | null> {
  if (request.method !== "POST") return null;
  const url = new URL(request.url);
  if (url.pathname !== SIGN_IN_MAGIC_LINK_PATH) return null;

  // Clone so the downstream handler still sees the original body.
  const cloned = request.clone();
  let parsed: unknown;
  try {
    parsed = await cloned.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    typeof (parsed as Record<string, unknown>).email !== "string"
  ) {
    return new Response(JSON.stringify({ error: "Email required" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }
  const emailValue = (parsed as Record<string, unknown>).email;
  if (typeof emailValue !== "string") {
    return new Response(JSON.stringify({ error: "Email required" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }
  const candidate = normalizeEmail(emailValue);
  if (!isOwnerEmail(candidate)) {
    return new Response(JSON.stringify({ error: "Email not authorized" }), {
      status: 403,
      headers: { "content-type": "application/json" },
    });
  }
  return null;
}

async function handle(request: Request): Promise<Response> {
  assertProductionSecret();
  const intercepted = await intercept(request);
  if (intercepted) return intercepted;
  return auth.handler(request);
}

export const GET = handle;
export const POST = handle;

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Export the handler for direct test invocation (avoids spinning up a Next
// dev server in integration tests).
export { handle as authRouteHandler };
