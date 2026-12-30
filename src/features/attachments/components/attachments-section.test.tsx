import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AttachmentDto } from "@/features/attachments/server/service";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const { AttachmentsSection } = await import("@/features/attachments/components/attachments-section");

const item = (over: Partial<AttachmentDto> = {}): AttachmentDto => ({ id: "f1", name: "<b>.pdf", size: 2048, addedBy: { name: "Rita" }, createdAt: "2026-12-07T09:58:00.000Z", canRemove: false, ...over });
const html = (attachments: AttachmentDto[], canAdd = true) => renderToStaticMarkup(<AttachmentsSection code="TN-000001" attachments={attachments} canAdd={canAdd} />);

describe("AttachmentsSection", () => {
  it("lists each file with a download link, its size and who added it, as text", () => {
    const out = html([item()]);
    for (const s of ['href="/api/tickets/TN-000001/attachments/f1"', "&lt;b&gt;.pdf", "2 KB", "Rita", "07 Dec 2026"]) expect(out).toContain(s);
    expect(out).not.toContain("<b>");
  });
  it("offers Remove only for your own file, and the file input only when you may add", () => {
    expect(html([item()])).not.toContain(">Remove<");
    expect(html([item({ canRemove: true })])).toContain(">Remove<");
    expect(html([], true)).toContain('type="file"');
    expect(html([], false)).not.toContain('type="file"');
  });
  it("says when there are no files", () => {
    expect(html([])).toContain("No files yet.");
  });
});
