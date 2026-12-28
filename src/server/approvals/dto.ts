/** One line of the approver's inbox. Never shown: the description, the extra fields, ids, e-mail addresses. */
type Keyed = { key: string; name: string };

export type ApprovalItemRow = {
  code: string;
  title: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  createdAt: Date;
  stepEnteredAt: Date;
  category: Keyed;
  subCategory: Keyed | null;
  requester: { name: string };
};

export type ApprovalItemDto = {
  code: string;
  title: string;
  priority: ApprovalItemRow["priority"];
  category: Keyed;
  subCategory: Keyed | null;
  requester: { name: string };
  createdAt: string;
  /** When the request started to wait for this approval (it can be later than createdAt after a resubmit). */
  waitingSince: string;
};

export function toApprovalItem(row: ApprovalItemRow): ApprovalItemDto {
  return {
    code: row.code,
    title: row.title,
    priority: row.priority,
    category: { key: row.category.key, name: row.category.name },
    subCategory: row.subCategory ? { key: row.subCategory.key, name: row.subCategory.name } : null,
    requester: { name: row.requester.name },
    createdAt: row.createdAt.toISOString(),
    waitingSince: row.stepEnteredAt.toISOString(),
  };
}
