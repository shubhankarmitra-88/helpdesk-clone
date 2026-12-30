"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { fileSize, uploadFile } from "@/features/attachments/lib/upload";
import type { AttachmentDto } from "@/features/attachments/server/service";
import { formatWhen } from "@/features/tickets/lib/ticket-view";
import { createChangeSender } from "@/shared/lib/send-change";

/** The files of a request: download, add and remove your own. The server decides who may do what. */
export function AttachmentsSection({ code, attachments, canAdd }: { code: string; attachments: AttachmentDto[]; canAdd: boolean }) {
  const router = useRouter();
  const [send] = useState(() => createChangeSender());
  const [sending, setSending] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const address = `/api/tickets/${encodeURIComponent(code)}/attachments`;

  async function add(input: HTMLInputElement) {
    const files = [...(input.files ?? [])];
    if (files.length === 0 || sending) return;
    setSending(true);
    setProblems([]);
    const failed: string[] = [];
    // One after the other: the server counts them, and the messages stay in order.
    for (const file of files) {
      const problem = await uploadFile(code, file);
      if (problem) failed.push(problem);
    }
    input.value = ""; // the same file can be chosen again
    setProblems(failed);
    setSending(false);
    router.refresh();
  }

  async function remove(id: string) {
    const result = await send("DELETE", `${address}/${id}`, {});
    if (result.kind === "busy") return;
    setRemoving(null);
    setProblems(result.kind === "error" ? [result.message] : []);
    router.refresh();
  }

  return (
    <div className="space-y-3 rounded-xl border bg-card p-5">
      {attachments.length === 0 && <p className="text-sm text-muted-foreground">No files yet.</p>}
      <ul aria-label="Files" className="space-y-2">
        {attachments.map((file) => (
          <li key={file.id} className="flex flex-wrap items-center gap-x-3 text-sm">
            <a className="font-semibold underline" href={`${address}/${file.id}`} download>{file.name}</a>
            <span className="text-xs text-muted-foreground">
              {fileSize(file.size)} · {file.addedBy.name} · <time dateTime={file.createdAt}>{formatWhen(file.createdAt)}</time>
            </span>
            {file.canRemove && (
              <span className="ml-auto flex gap-3 text-xs">
                {removing === file.id ? (
                  <>
                    <button type="button" className="font-semibold text-red-700 underline" onClick={() => void remove(file.id)}>Yes, remove</button>
                    <button type="button" className="underline" onClick={() => setRemoving(null)}>Keep</button>
                  </>
                ) : (
                  <button type="button" className="underline" onClick={() => setRemoving(file.id)}>Remove</button>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
      {problems.length > 0 && (
        <ul role="alert" className="text-sm font-medium text-red-700">
          {problems.map((problem) => <li key={problem}>{problem}</li>)}
        </ul>
      )}
      {canAdd && (
        <label className="block text-sm">
          <span className="font-semibold">{sending ? "Uploading…" : "Add files"}</span>
          <span className="ml-2 text-xs text-muted-foreground">PDF, images, Office, text, CSV or ZIP. 25 MB each, 10 in total.</span>
          <input type="file" multiple disabled={sending} onChange={(event) => void add(event.target)} className="mt-1 block w-full text-sm" />
        </label>
      )}
    </div>
  );
}
