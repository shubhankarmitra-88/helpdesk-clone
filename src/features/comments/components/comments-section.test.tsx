import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CommentDto } from "@/features/comments/server/service";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const { CommentsSection } = await import("@/features/comments/components/comments-section");

const comment = (over: Partial<CommentDto> = {}): CommentDto => ({
  id: "c1", author: { name: "Rita" }, body: "Line one\nLine two", visibility: "PUBLIC", createdAt: "2026-12-07T09:58:00.000Z", edited: false, canChange: false, ...over,
});
const html = (comments: CommentDto[], canComment = true, canCommentInternal = false) =>
  renderToStaticMarkup(<CommentsSection code="TN-000001" comments={comments} canComment={canComment} canCommentInternal={canCommentInternal} />);

describe("CommentsSection", () => {
  it("shows each comment with its author, time and line breaks", () => {
    const out = html([comment(), comment({ id: "c2", edited: true, body: "Second" })]);
    for (const s of ["Rita", "07 Dec 2026, 03:28 PM IST", "Line one\nLine two", "Second", "(edited)"]) expect(out).toContain(s);
    expect(out).toContain("whitespace-pre-wrap");
  });
  it("marks an internal note", () => {
    expect(html([comment({ visibility: "INTERNAL" })])).toContain("Internal note");
    expect(html([comment()])).not.toContain("Internal note");
  });
  it("never treats a comment as HTML", () => {
    expect(html([comment({ body: "<img src=x onerror=1>" })])).not.toContain("<img");
  });
  it("offers Edit and Delete only for a comment that can still change", () => {
    expect(html([comment()])).not.toContain(">Edit<");
    const out = html([comment({ canChange: true })]);
    expect(out).toContain(">Edit<");
    expect(out).toContain(">Delete<");
  });
  it("shows the box only to people who may write, and the internal choice only to the team", () => {
    expect(html([], false)).not.toContain("<textarea");
    expect(html([], true, false)).toContain('maxLength="5000"');
    expect(html([], true, false)).not.toContain('value="INTERNAL"');
    expect(html([], true, true)).toContain('value="INTERNAL"');
  });
  it("says when there are no comments", () => {
    expect(html([])).toContain("No comments yet.");
  });
});
