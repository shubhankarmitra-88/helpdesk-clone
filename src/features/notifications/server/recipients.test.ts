import { describe, expect, it } from "vitest";
import { recipientsFor, type Change } from "@/features/notifications/server/recipients";

const base = { requesterId: "req", approverId: "mgr", assigneeId: "ra", staffIds: ["ra", "la"], actorId: "x", from: "PENDING_ASSIGNMENT", to: "PENDING_ASSIGNMENT" } as const;
const who = (kind: Change["kind"], over: Partial<Change> = {}) => recipientsFor({ ...base, kind, ...over } as Change).map((r) => `${r.userId}:${r.type}`);

describe("recipientsFor", () => {
  it("tells the approver that a request waits, and the team that a request is in the queue", () => {
    expect(who("create", { actorId: "req", to: "WAITING_FOR_APPROVAL", assigneeId: null })).toEqual(["mgr:APPROVAL_NEEDED"]);
    expect(who("create", { actorId: "req", to: "PENDING_ASSIGNMENT", assigneeId: null })).toEqual(["ra:NEW_IN_QUEUE", "la:NEW_IN_QUEUE"]);
    expect(who("approve", { actorId: "mgr", assigneeId: null })).toEqual(["req:APPROVED", "ra:NEW_IN_QUEUE", "la:NEW_IN_QUEUE"]);
  });

  it("tells the requester about each decision and each step", () => {
    expect(who("reject", { actorId: "mgr" })).toEqual(["req:REJECTED"]);
    expect(who("request_changes", { actorId: "mgr" })).toEqual(["req:CHANGES_REQUESTED"]);
    expect(who("assign", { actorId: "ra" })).toEqual(["req:PICKED_UP"]);
    expect(who("start", { actorId: "ra" })).toEqual(["req:STARTED"]);
    expect(who("resolve", { actorId: "ra" })).toEqual(["req:RESOLVED"]);
  });

  it("tells the new assignee, the person who must confirm again, and the people who were working", () => {
    expect(who("reassign", { actorId: "la", assigneeId: "rb" })).toEqual(["rb:ASSIGNED_TO_YOU", "req:PICKED_UP"]);
    expect(who("close", { actorId: "req" })).toEqual(["ra:CLOSED"]);
    expect(who("withdraw", { actorId: "req" })).toEqual(["ra:WITHDRAWN"]);
    expect(who("withdraw", { actorId: "req", from: "WAITING_FOR_APPROVAL", assigneeId: null })).toEqual(["mgr:WITHDRAWN"]);
    expect(who("resubmit", { actorId: "req", from: "NEEDS_CHANGES", to: "WAITING_FOR_APPROVAL" })).toEqual(["mgr:APPROVAL_NEEDED"]);
    expect(who("edit", { actorId: "req", from: "NEEDS_CHANGES", to: "WAITING_FOR_APPROVAL" })).toEqual(["mgr:APPROVAL_NEEDED"]);
    expect(who("edit", { actorId: "req" })).toEqual([]);
  });

  it("sends comments to the other side, and keeps internal notes inside the team", () => {
    expect(who("comment_public", { actorId: "ra" })).toEqual(["req:COMMENT"]);
    expect(who("comment_public", { actorId: "req" })).toEqual(["ra:COMMENT"]);
    expect(who("comment_public", { actorId: "req", to: "WAITING_FOR_APPROVAL", assigneeId: null })).toEqual(["mgr:COMMENT"]);
    expect(who("comment_internal", { actorId: "la" })).toEqual(["ra:COMMENT"]);
    expect(who("comment_internal", { actorId: "ra" })).toEqual([]);
  });

  it("never tells the person who did it, and tells each person once", () => {
    expect(who("assign", { actorId: "req" })).toEqual([]);
    expect(who("reassign", { actorId: "la", assigneeId: "req" })).toEqual(["req:ASSIGNED_TO_YOU"]);
  });
});
