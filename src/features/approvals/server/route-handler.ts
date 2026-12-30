import type { AuthedArgs } from "@/shared/auth/route";
import { readOptionalJsonObject } from "@/shared/server/body";
import { getDb } from "@/shared/server/db";
import { json } from "@/shared/server/http";
import type { DecisionKind } from "@/features/approvals/server/input";
import { decide } from "@/features/approvals/server/service";

type DecisionContext = { params: Promise<{ code: string }> };

/**
 * The handler of the three decision routes (approve, reject, request changes). It is the same for all three, so it is
 * written once. Each route file passes it to handleAuthed(): that wrapper answers 401 before this code reads anything.
 * The body may be left out (a missing reason is reported by the service as a 400 on the field "reason").
 */
export const decisionHandler =
  (kind: DecisionKind) =>
  async ({ request, user, context }: AuthedArgs<DecisionContext>): Promise<Response> => {
    const { code } = await context.params;
    const body = await readOptionalJsonObject(request); // 415, 413 or 400 before anything else happens
    return json({ ticket: await decide(getDb(), user, code, kind, body) }, { headers: { "cache-control": "no-store" } });
  };
