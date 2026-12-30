"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/shared/ui/button";
import { createChangeSender } from "@/shared/lib/send-change";

type Props = {
  code: string;
  version: number;
  canPickUp: boolean;
  canStart: boolean;
  canResolve: boolean;
  canClose: boolean;
  assignees: { id: string; name: string }[];
};

/** The steps of the work: the team picks up, starts and resolves; the requester confirms; a lead gives it to someone. */
export function WorkActions({ code, version, canPickUp, canStart, canResolve, canClose, assignees }: Props) {
  const router = useRouter();
  const [send] = useState(() => createChangeSender());
  const [assignee, setAssignee] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  if (!canPickUp && !canStart && !canResolve && !canClose && assignees.length === 0) return null;

  async function run(action: "assign" | "status", body: Record<string, unknown>) {
    setSending(true);
    setMessage("");
    const result = await send("POST", `/api/tickets/${encodeURIComponent(code)}/${action}`, { ...body, expectedVersion: version });
    if (result.kind === "busy") return;
    setSending(false);
    if (result.kind === "error") setMessage(Object.values(result.fields).flat()[0] ?? result.message);
    else setAssignee("");
    // Load the page again with the new state, also when someone else changed the request first.
    if (result.kind === "done" || result.stale) router.refresh();
  }

  return (
    <section aria-label="Work" className="space-y-3 rounded-xl border bg-card p-5">
      {canClose && <p className="text-sm font-semibold">Is your problem solved?</p>}
      {message && <p role="alert" className="text-sm font-medium text-red-700">{message}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {canPickUp && <Button type="button" disabled={sending} onClick={() => void run("assign", {})}>Pick up</Button>}
        {canStart && <Button type="button" disabled={sending} onClick={() => void run("status", { status: "BEING_WORKED_ON" })}>Start work</Button>}
        {canResolve && <Button type="button" variant="outline" disabled={sending} onClick={() => void run("status", { status: "RESOLVED" })}>Mark resolved</Button>}
        {canClose && <Button type="button" disabled={sending} onClick={() => void run("status", { status: "DONE" })}>Yes, it is fixed</Button>}
        {assignees.length > 0 && (
          <form
            className="ml-auto flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (assignee) void run("assign", { assigneeId: assignee });
            }}
          >
            <label htmlFor="assignee" className="text-sm">Give it to</label>
            <select id="assignee" value={assignee} onChange={(event) => setAssignee(event.target.value)} className="rounded-[10px] border bg-card px-3 py-2 text-sm">
              <option value="">Choose…</option>
              {assignees.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
            </select>
            <Button type="submit" variant="outline" disabled={sending || !assignee}>Assign</Button>
          </form>
        )}
      </div>
    </section>
  );
}
