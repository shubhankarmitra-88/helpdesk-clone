"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/shared/ui/button";
import { createDecider, type DecisionAction } from "@/features/approvals/lib/decision";

const WITH_REASON = {
  "request-changes": { label: "What must change?", confirm: "Send back" },
  reject: { label: "Why do you reject it?", confirm: "Reject request" },
} as const;

/** Approve with one click. Sending back and rejecting ask for a reason first, so they take two steps. */
export function DecisionPanel({ code, version }: { code: string; version: number }) {
  const router = useRouter();
  const [decide] = useState(() => createDecider());
  const [asking, setAsking] = useState<keyof typeof WITH_REASON | null>(null);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  async function send(action: DecisionAction) {
    setSending(true);
    setMessage("");
    const result = await decide(code, action, version, reason);
    if (result.kind === "busy") return;
    setSending(false);
    if (result.kind === "error") setMessage(result.message);
    else {
      setAsking(null);
      setReason("");
    }
    // Load the page again with the new state (also when another person changed the request first).
    if (result.kind === "done" || result.stale) router.refresh();
  }

  return (
    <section aria-label="Your decision" className="space-y-3 rounded-xl border border-primary/30 bg-card p-5">
      <p className="text-sm font-semibold">This request waits for your approval.</p>
      {message && <p role="alert" className="text-sm font-medium text-red-700">{message}</p>}
      {asking ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send(asking);
          }}
          className="space-y-2"
        >
          <label htmlFor="decision-reason" className="block text-sm">{WITH_REASON[asking].label}</label>
          <textarea id="decision-reason" autoFocus required rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-[10px] border bg-card px-3 py-2 text-sm" />
          <div className="flex gap-2">
            <Button type="submit" disabled={sending}>{WITH_REASON[asking].confirm}</Button>
            <Button type="button" variant="outline" disabled={sending} onClick={() => { setAsking(null); setMessage(""); }}>Cancel</Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={sending} onClick={() => void send("approve")}>Approve</Button>
          <Button type="button" variant="outline" disabled={sending} onClick={() => setAsking("request-changes")}>Request changes</Button>
          <Button type="button" variant="outline" disabled={sending} onClick={() => setAsking("reject")}>Reject</Button>
        </div>
      )}
    </section>
  );
}
