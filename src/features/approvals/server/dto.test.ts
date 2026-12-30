import { describe, expect, it } from "vitest";
import { toApprovalItem } from "@/features/approvals/server/dto";

const row = {
  code: "TN-000028", title: "Laptop keeps freezing", priority: "HIGH", createdAt: new Date("2026-12-07T09:58:00.000Z"), stepEnteredAt: new Date("2026-12-08T10:00:00.456Z"),
  category: { key: "hardware", name: "Hardware Request" }, subCategory: { key: "laptop", name: "Laptop" }, requester: { name: "Shubhankar Mitra" },
};

describe("toApprovalItem", () => {
  it("shows what an approver needs to decide whether to open the request, and since when it waits", () => {
    expect(toApprovalItem(row as never)).toEqual({
      code: "TN-000028", title: "Laptop keeps freezing", priority: "HIGH",
      category: { key: "hardware", name: "Hardware Request" }, subCategory: { key: "laptop", name: "Laptop" },
      requester: { name: "Shubhankar Mitra" }, createdAt: "2026-12-07T09:58:00.000Z", waitingSince: "2026-12-08T10:00:00.456Z",
    });
  });

  it("has no sub-category when there is none", () => {
    expect(toApprovalItem({ ...row, subCategory: null } as never).subCategory).toBeNull();
  });

  it("shows only key and name of the category and the sub-category, even when the row has more", () => {
    const text = JSON.stringify(
      toApprovalItem({ ...row, category: { key: "hardware", name: "Hardware Request", id: "CAT-SECRET" }, subCategory: { key: "laptop", name: "Laptop", id: "SUB-SECRET" } } as never),
    );
    expect(text).not.toContain("CAT-SECRET");
    expect(text).not.toContain("SUB-SECRET");
  });

  it("never shows the description, the extra fields, ids or e-mail addresses", () => {
    const text = JSON.stringify(toApprovalItem({ ...row, id: "uuid-1", description: "SECRET DESCRIPTION", extra: { a: "SECRET EXTRA" }, requesterId: "u1", requester: { name: "R", email: "r@x.test" } } as never));
    for (const secret of ["uuid-1", "SECRET DESCRIPTION", "SECRET EXTRA", "u1", "r@x.test"]) expect(text).not.toContain(secret);
  });
});
