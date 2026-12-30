/**
 * Kinds of audit event (docs/engineering/TECH_DESIGN.md §3). The AuditEvent table is append-only:
 * the database rejects UPDATE and DELETE on it. This list must match the AuditEventType enum in the
 * database (a test compares them). To add a kind: add it here, add a migration (ALTER TYPE ... ADD VALUE),
 * and add it to the test.
 */
export const AUDIT_EVENT_TYPES = [
  "CREATED",
  "EDITED",
  "STATUS_CHANGED",
  "APPROVED",
  "REJECTED",
  "CHANGES_REQUESTED",
  "ROUTED",
  "ASSIGNED",
  "REASSIGNED",
  "PRIORITY_CHANGED",
  "WITHDRAWN",
  "COMMENTED",
  "NUDGED",
  "ESCALATED",
] as const;

export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];
