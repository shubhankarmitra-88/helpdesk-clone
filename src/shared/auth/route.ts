import { getCurrentUser, type CurrentUser } from "@/shared/auth/current-user";
import { assertCan, type GlobalAction } from "@/shared/auth/policy";
import { AppError } from "@/shared/server/errors";
import { handle } from "@/shared/server/http";

export type AuthedArgs<C> = { request: Request; context: C; user: CurrentUser; requestId: string };

/**
 * Wraps an API route handler so it cannot run for an anonymous or deactivated user.
 *
 * - Signed out, deactivated or deleted user: 401 in the shared error shape. The handler never runs and
 *   the request body is never read.
 * - `options.can` names a global permission (for example "admin:access"). Without it: 403.
 * - Everything `handle()` does still applies: request id, one log line, error mapping.
 *
 * Ticket permissions need the ticket, so the handler loads it and calls `assertCan(user, action, ticket)`.
 * Every API route except the public ones must be exported through this wrapper;
 * `src/shared/auth/guards.test.ts` fails when one is not.
 */
export function handleAuthed<C = unknown>(fn: (args: AuthedArgs<C>) => Promise<Response>, options: { can?: GlobalAction } = {}) {
  return handle<C>(async (request, context, requestId) => {
    const user = await getCurrentUser();
    if (!user) throw new AppError("UNAUTHENTICATED", "Sign in required.");
    if (options.can) assertCan(user, options.can);
    return fn({ request, context, user, requestId });
  });
}
