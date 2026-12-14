import { headers as nextHeaders } from "next/headers";

import { auth } from "./index";

/**
 * Read the current session from a server context (RSC, server action, route
 * handler). Returns `null` if no valid session.
 *
 * Server actions and other privileged paths MUST call this themselves —
 * layout/middleware guards do not protect actions (per pre-Phase-4
 * design review item #3).
 */
export async function getSession() {
  const h = await nextHeaders();
  return auth.api.getSession({ headers: h });
}

/**
 * Throws `UnauthorizedError` if no session. Use as the first line of any
 * privileged server action.
 */
export async function requireSession() {
  const s = await getSession();
  if (!s) throw new UnauthorizedError();
  return s;
}

export class UnauthorizedError extends Error {
  constructor() {
    super("Unauthorized");
    this.name = "UnauthorizedError";
  }
}
