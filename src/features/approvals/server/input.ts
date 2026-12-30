import { FieldErrorCollector } from "@/shared/server/errors";

/**
 * The body of approve, reject and request-changes.
 * - approve: { expectedVersion? }
 * - reject, request_changes: { reason, expectedVersion? }
 * The reason is passed on as it is: the state machine trims it, checks it (required, 1-1000 characters, no control
 * characters) and reports problems in one place. Only the keys and the version are checked here.
 */
export type DecisionKind = "approve" | "reject" | "request_changes";
export type DecisionInput = { reason?: unknown; expectedVersion?: number };

const MAX_UNKNOWN_REPORTED = 20;
const MAX_VERSION = 2147483647; // the size of the database column

export function parseDecisionBody(kind: DecisionKind, body: Record<string, unknown>): DecisionInput {
  const errors = new FieldErrorCollector();
  const allowed = new Set(kind === "approve" ? ["expectedVersion"] : ["reason", "expectedVersion"]);
  const out: DecisionInput = {};

  if (Object.hasOwn(body, "expectedVersion")) {
    const v = body.expectedVersion;
    if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_VERSION) out.expectedVersion = v;
    else errors.add("expectedVersion", `must be a whole number from 1 to ${MAX_VERSION}`);
  }
  if (kind !== "approve" && Object.hasOwn(body, "reason")) out.reason = body.reason;

  const unknown = Object.keys(body).filter((k) => !allowed.has(k));
  for (const key of unknown.slice(0, MAX_UNKNOWN_REPORTED)) errors.add(key.length > 40 ? `${key.slice(0, 40)}…` : key, "is not a field of this request");
  if (unknown.length > MAX_UNKNOWN_REPORTED) errors.add("body", `has ${unknown.length - MAX_UNKNOWN_REPORTED} more unknown fields`);

  errors.throwIfAny();
  return out;
}
