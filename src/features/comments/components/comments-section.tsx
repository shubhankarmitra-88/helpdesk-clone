"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/shared/ui/button";
import { createChangeSender } from "@/shared/lib/send-change";
import { formatWhen } from "@/features/tickets/lib/ticket-view";
import type { CommentDto, Visibility } from "@/features/comments/server/service";

const box = "w-full rounded-[10px] border bg-card px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ring";

/** The comments of a request and the box to write one. The server decides who may read and write what. */
export function CommentsSection({ code, comments, canComment, canCommentInternal }: { code: string; comments: CommentDto[]; canComment: boolean; canCommentInternal: boolean }) {
  const router = useRouter();
  const [send] = useState(() => createChangeSender());
  const [text, setText] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("PUBLIC");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const address = `/api/tickets/${encodeURIComponent(code)}/comments`;

  async function run(method: "POST" | "PATCH" | "DELETE", url: string, body: Record<string, unknown>, done: () => void) {
    setSending(true);
    setMessage("");
    const result = await send(method, url, body);
    if (result.kind === "busy") return;
    setSending(false);
    if (result.kind === "error") setMessage(result.fields.body ? `Comment ${result.fields.body.join(" ")}` : result.message);
    else done();
    if (result.kind === "done" || result.stale) router.refresh();
  }

  return (
    <div className="space-y-3 rounded-xl border bg-card p-5">
      {comments.length === 0 && <p className="text-sm text-muted-foreground">No comments yet.</p>}
      <ul className="space-y-3">
        {comments.map((comment) => (
          <li key={comment.id} className={comment.visibility === "INTERNAL" ? "rounded-[10px] border border-pill-yellow/50 bg-pill-yellow/10 p-3" : "border-l-2 pl-3"}>
            <p className="text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">{comment.author.name}</span> · <time dateTime={comment.createdAt}>{formatWhen(comment.createdAt)}</time>
              {comment.edited && " (edited)"}
              {comment.visibility === "INTERNAL" && <span className="ml-2 font-semibold uppercase">Internal note</span>}
            </p>
            {editing?.id === comment.id ? (
              <form
                className="mt-2 space-y-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run("PATCH", `${address}/${comment.id}`, { body: editing.text }, () => setEditing(null));
                }}
              >
                <textarea aria-label="Edit comment" rows={3} maxLength={5000} value={editing.text} onChange={(e) => setEditing({ id: comment.id, text: e.target.value })} className={box} />
                <div className="flex gap-2">
                  <Button type="submit" disabled={sending}>Save</Button>
                  <Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
                </div>
              </form>
            ) : (
              <p className="whitespace-pre-wrap break-words text-sm">{comment.body}</p>
            )}
            {comment.canChange && editing?.id !== comment.id && (
              <div className="mt-1 flex gap-3 text-xs">
                {deleting === comment.id ? (
                  <>
                    <span>Delete this comment?</span>
                    <button type="button" disabled={sending} className="font-semibold text-red-700 underline" onClick={() => void run("DELETE", `${address}/${comment.id}`, {}, () => setDeleting(null))}>Yes, delete</button>
                    <button type="button" className="underline" onClick={() => setDeleting(null)}>Keep</button>
                  </>
                ) : (
                  <>
                    <button type="button" className="underline" onClick={() => setEditing({ id: comment.id, text: comment.body })}>Edit</button>
                    <button type="button" className="underline" onClick={() => setDeleting(comment.id)}>Delete</button>
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {message && <p role="alert" className="text-sm font-medium text-red-700">{message}</p>}
      {canComment && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void run("POST", address, { body: text, visibility }, () => {
              setText("");
              setVisibility("PUBLIC");
            });
          }}
        >
          <textarea aria-label="Write a comment" placeholder="Write a comment…" rows={3} maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} className={box} />
          <div className="flex flex-wrap items-center gap-4 text-sm">
            {canCommentInternal && (
              <fieldset className="flex gap-4">
                <legend className="sr-only">Who can read it</legend>
                {(["PUBLIC", "INTERNAL"] as const).map((choice) => (
                  <label key={choice} className="flex items-center gap-1.5">
                    <input type="radio" name="visibility" value={choice} checked={visibility === choice} onChange={() => setVisibility(choice)} />
                    {choice === "PUBLIC" ? "Everyone on this request" : "Internal note (team only)"}
                  </label>
                ))}
              </fieldset>
            )}
            <Button type="submit" className="ml-auto" disabled={sending || text.trim() === ""}>{visibility === "INTERNAL" ? "Add internal note" : "Post comment"}</Button>
          </div>
        </form>
      )}
    </div>
  );
}
