import { describe, expect, it } from "vitest";
import type { PolicyUser } from "@/shared/auth/policy";
import { AppError } from "@/shared/server/errors";
import { pickApprover } from "@/features/tickets/server/approver";

const manager: PolicyUser = { id: "mgr", roles: ["APPROVER", "REQUESTER"], groupId: null };
const lead: PolicyUser = { id: "lead", roles: ["LEAD", "RESOLVER", "REQUESTER"], groupId: "it" };
const pick = (extra: Partial<Parameters<typeof pickApprover>[0]> = {}) =>
  pickApprover({ needsApproval: true, requesterId: "req", manager, groupLead: lead, ...extra });
const refusal = (extra: Partial<Parameters<typeof pickApprover>[0]>): AppError => {
  try {
    pick(extra);
  } catch (e) {
    return e as AppError;
  }
  throw new Error("expected a refusal");
};

describe("pickApprover", () => {
  it("needs nobody when the category needs no approval", () => {
    expect(pick({ needsApproval: false })).toEqual({ approverId: null, source: "none" });
    expect(pick({ needsApproval: false, manager: null, groupLead: null })).toEqual({ approverId: null, source: "none" });
  });

  it("chooses the requester's manager", () => {
    expect(pick()).toEqual({ approverId: "mgr", source: "manager" });
  });

  it("accepts a manager who has the LEAD role instead of APPROVER", () => {
    expect(pick({ manager: { id: "m2", roles: ["LEAD"], groupId: "it" } })).toEqual({ approverId: "m2", source: "manager" });
  });

  describe("falls back to the resolver group's lead when the manager is not usable", () => {
    it.each([
      ["there is no manager", { manager: null }],
      ["the manager is inactive", { manager: { ...manager, active: false } }],
      ["the manager has neither the APPROVER nor the LEAD role", { manager: { id: "m", roles: ["REQUESTER"], groupId: null } as PolicyUser }],
      ["the manager is the requester", { manager: { ...manager, id: "req" } }],
    ])("when %s", (_name, extra) => {
      expect(pick(extra as never)).toEqual({ approverId: "lead", source: "group_lead" });
    });
  });

  describe("refuses (NO_APPROVER, 409) when nobody can approve", () => {
    it.each([
      ["no manager and no lead", { manager: null, groupLead: null }],
      ["no manager and an inactive lead", { manager: null, groupLead: { ...lead, active: false } }],
      ["no manager and a lead without the LEAD role", { manager: null, groupLead: { id: "l", roles: ["RESOLVER"], groupId: "it" } as PolicyUser }],
      ["no manager and the requester is the lead (self-approval is blocked)", { manager: null, groupLead: { ...lead, id: "req" } }],
      ["an unusable manager and the requester is the lead", { manager: { ...manager, active: false }, groupLead: { ...lead, id: "req" } }],
    ])("when there is %s", (_name, extra) => {
      const error = refusal(extra as never);
      expect([error.code, error.status]).toEqual(["NO_APPROVER", 409]);
      expect(error.message).toBe("No approver is available for this request. Ask an admin to set your manager.");
    });
  });

  it("prefers a usable manager over the lead", () => {
    expect(pick({ groupLead: { ...lead, id: "other-lead" } }).source).toBe("manager");
  });

  it("never returns the requester as the approver", () => {
    for (const extra of [{ manager: { ...manager, id: "req" } }, { manager: null, groupLead: { ...lead, id: "req" } }]) {
      try {
        expect(pick(extra as never).approverId).not.toBe("req");
      } catch (e) {
        expect((e as AppError).code).toBe("NO_APPROVER");
      }
    }
  });
});
