import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmailApproval } from "@/features/approvals/components/email-approval";

const view = { code: "TN-000001", title: "<b>New laptop</b>", requester: "Rita", approver: "Maya", category: "Hardware", priority: "MEDIUM" as const, description: "slow", fields: [{ label: "Justification", value: "builds" }], version: 3 };

describe("EmailApproval", () => {
  it("shows who asks for what, as text, with one Approve button and a signed-in way to say no", () => {
    const out = renderToStaticMarkup(<EmailApproval token="tok" request={view} />);
    for (const s of ["TN-000001", "&lt;b&gt;New laptop&lt;/b&gt;", "Rita", "Maya", "Hardware", "slow", "Justification", "builds", ">Approve<", 'href="/tickets/TN-000001"']) expect(out).toContain(s);
    expect(out).not.toContain("<b>");
    expect(out).not.toContain("tok"); // the token is not written into the page
  });
});
