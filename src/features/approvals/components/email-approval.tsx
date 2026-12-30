"use client";

import Link from "next/link";
import { useState } from "react";
import type { ApprovalView } from "@/features/approvals/server/links";
import { PRIORITY_LABEL } from "@/features/tickets/lib/ticket-labels";
import { Button } from "@/shared/ui/button";

/** The page behind the email link. The token is read from the address when the button is pressed. */
export function EmailApproval({ token, request }: { token: string; request: ApprovalView }) {
  const [state, setState] = useState<"ready" | "sending" | "done">("ready");
  const [problem, setProblem] = useState<string | null>(null);
  const ticketPage = `/tickets/${request.code}`;

  async function approve() {
    setState("sending");
    setProblem(null);
    try {
      const response = await fetch("/api/email-approval", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, expectedVersion: request.version }) });
      if (response.ok) return setState("done");
      const { error } = (await response.json()) as { error?: { message?: string } };
      setProblem(error?.message ?? "It did not work. Try again.");
    } catch {
      setProblem("It did not work. Check your connection and try again.");
    }
    setState("ready");
  }

  if (state === "done") {
    return (
      <div role="status" className="space-y-2 rounded-xl border bg-card p-5 text-sm">
        <p className="font-semibold">{request.code} is approved.</p>
        <p>The team is told. You can close this page.</p>
      </div>
    );
  }
  const rows = [
    { label: "Requested by", value: request.requester },
    { label: "Category", value: request.category },
    { label: "Priority", value: PRIORITY_LABEL[request.priority] },
    { label: "Description", value: request.description },
    ...request.fields,
  ];
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{request.approver}, this request waits for your approval.</p>
      <h1 className="font-display text-xl font-bold">{request.title}</h1>
      <p className="font-mono text-xs">{request.code}</p>
      <dl className="space-y-3 rounded-xl border bg-card p-5">
        {rows.map((row) => (
          <div key={row.label}>
            <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">{row.label}</dt>
            <dd className="whitespace-pre-wrap break-words text-sm">{row.value}</dd>
          </div>
        ))}
      </dl>
      {problem && <p role="alert" className="text-sm font-medium text-red-700">{problem} <button type="button" className="underline" onClick={() => location.reload()}>Reload</button></p>}
      <Button type="button" disabled={state === "sending"} onClick={() => void approve()}>Approve</Button>
      <p className="text-sm">
        To reject or to ask for changes, <Link className="underline" href={ticketPage}>open the request</Link> (sign-in needed). Files and comments are there too.
      </p>
    </div>
  );
}
