/** Paths anyone may open without signing in. Everything else needs a session. */
const PUBLIC_EXACT = new Set(["/login", "/api/health", "/favicon.ico", "/api/email-approval"]);
const PUBLIC_PREFIX = ["/api/auth/", "/_next/", "/a/"];

export function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT.has(pathname)) return true;
  return PUBLIC_PREFIX.some((prefix) => pathname.startsWith(prefix));
}

export type AccessDecision = { action: "allow" } | { action: "login" } | { action: "unauthorized" };

/**
 * First line of defense, run in proxy.ts. It is only an optimistic check on the cookie.
 * Pages and API routes must still check the user themselves.
 * Pages go to the login page; API calls get 401 JSON (a redirect would confuse API clients).
 */
export function decideAccess(input: { pathname: string; signedIn: boolean }): AccessDecision {
  if (isPublicPath(input.pathname)) return { action: "allow" };
  if (input.signedIn) return { action: "allow" };
  return input.pathname.startsWith("/api/") ? { action: "unauthorized" } : { action: "login" };
}
