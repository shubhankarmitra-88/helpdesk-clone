import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { decideAccess } from "@/shared/auth/access";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/shared/server/request-id";

// Optimistic check only (see Next.js docs: proxy is not a full authorization layer).
// Pages and API routes verify the user again with getCurrentUser().
//
// With a lazy Auth.js config, auth(handler) returns a Promise of the real handler. Next.js needs
// a function export, so `proxy` awaits it on each request.
const handler = auth((request) => {
  const { pathname, search } = request.nextUrl;
  const decision = decideAccess({ pathname, signedIn: Boolean(request.auth?.user) });

  if (decision.action === "unauthorized") {
    // Same shape as every other API error (see src/shared/server/errors.ts), with a request id.
    const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required.", requestId } },
      { status: 401, headers: { "cache-control": "no-store", [REQUEST_ID_HEADER]: requestId } },
    );
  }
  if (decision.action === "login") {
    const login = new URL("/login", request.nextUrl);
    if (pathname !== "/") login.searchParams.set("callbackUrl", pathname + search);
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
});

export async function proxy(request: NextRequest, event: NextFetchEvent) {
  const run = (await handler) as unknown as (request: NextRequest, event: NextFetchEvent) => Promise<Response>;
  return run(request, event);
}

export const config = {
  // Skip static files and images; the decision function handles the rest.
  // Also skipped: the file upload path. Next.js keeps only the first 10 MB of a body that goes through the proxy, and
  // the route checks the user itself (handleAuthed). e2e/attachments.spec.ts fails if this is changed.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/tickets/[^/]+/attachments$|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
