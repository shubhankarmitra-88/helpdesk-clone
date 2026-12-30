"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { DynamicFields } from "@/features/tickets/components/dynamic-fields";
import { controlClass, FieldError, invalid, labelClass } from "@/features/tickets/components/form-field";
import { Button } from "@/shared/ui/button";
import { fieldValue, type FormCategory } from "@/features/tickets/lib/new-request";
import { createChangeSender } from "@/shared/lib/send-change";
import type { TicketDto } from "@/features/tickets/server/dto";

type Fields = FormCategory["fields"];
export type EditValues = { title: string; description: string; extra: Record<string, string> };
type Errors = Record<string, string[]>;

export const startValues = (ticket: TicketDto): EditValues => ({ title: ticket.title, description: ticket.description, extra: ticket.extra });

export function editBody(ticket: TicketDto, fields: Fields, values: EditValues) {
  const extra = Object.fromEntries(fields.map((f) => [f.key, fieldValue(f, values.extra)]).filter(([, value]) => value !== ""));
  return { title: values.title, description: values.description, extra, expectedVersion: ticket.version };
}

/** Title, description and the extra fields. The type and the priority cannot be changed. */
export function EditFields({ values, fields, errors, onChange }: { values: EditValues; fields: Fields; errors: Errors; onChange: (next: EditValues) => void }) {
  return (
    <div
      className="space-y-4"
      onChange={(event) => {
        const { name, value } = event.target as unknown as { name: string; value: string };
        if (name.startsWith("extra.")) onChange({ ...values, extra: { ...values.extra, [name.slice("extra.".length)]: value } });
        else if (name === "title" || name === "description") onChange({ ...values, [name]: value });
      }}
    >
      <div>
        <label htmlFor="edit-title" className={labelClass}>Title *</label>
        <input id="edit-title" name="title" value={values.title} onChange={noop} className={controlClass} {...invalid("title", errors, "edit")} />
        <FieldError name="title" errors={errors} form="edit" />
      </div>
      <div>
        <label htmlFor="edit-description" className={labelClass}>Description *</label>
        <textarea id="edit-description" name="description" rows={5} value={values.description} onChange={noop} className={controlClass} {...invalid("description", errors, "edit")} />
        <FieldError name="description" errors={errors} form="edit" />
      </div>
      <DynamicFields fields={fields} extra={values.extra} errors={errors} form="edit" />
    </div>
  );
}

// The wrapper reads every change. React only needs to know the fields are controlled.
function noop() {}

/** What the requester can do with the request: edit it, or withdraw it. */
export function TicketActions({ ticket, fields, canEdit, canWithdraw }: { ticket: TicketDto; fields: Fields; canEdit: boolean; canWithdraw: boolean }) {
  const router = useRouter();
  const [send] = useState(() => createChangeSender());
  const [values, setValues] = useState<EditValues | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  if (!canEdit && !canWithdraw) return null;
  const again = ticket.status === "NEEDS_CHANGES";
  const address = `/api/tickets/${encodeURIComponent(ticket.code)}`;

  function close() {
    setValues(null);
    setConfirming(false);
    setErrors({});
    setMessage("");
  }

  async function run(method: "POST" | "PATCH", url: string, body: Record<string, unknown>) {
    setSending(true);
    setMessage("");
    const result = await send(method, url, body);
    if (result.kind === "busy") return;
    setSending(false);
    if (result.kind === "done") close();
    else {
      setErrors(result.fields);
      setMessage(result.message);
    }
    // Load the page again with the new state, also when someone else changed the request first.
    if (result.kind === "done" || result.stale) router.refresh();
  }

  return (
    <section aria-label="Actions" className="space-y-3 rounded-xl border bg-card p-5">
      {again && !values && <p className="text-sm font-semibold">Your approver asked for changes. See the reason under Activity.</p>}
      {message && <p role="alert" className="text-sm font-medium text-red-700">{message}</p>}
      {values ? (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void run("PATCH", address, editBody(ticket, fields, values));
          }}
          className="space-y-4"
        >
          <EditFields values={values} fields={fields} errors={errors} onChange={setValues} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={sending} onClick={close}>Cancel</Button>
            <Button type="submit" disabled={sending}>{again ? "Save and send again" : "Save changes"}</Button>
          </div>
        </form>
      ) : confirming ? (
        <div className="space-y-2">
          <p className="text-sm">Withdraw this request? You cannot undo this.</p>
          <div className="flex gap-2">
            <Button type="button" disabled={sending} onClick={() => void run("POST", `${address}/withdraw`, { expectedVersion: ticket.version })}>Yes, withdraw</Button>
            <Button type="button" variant="outline" disabled={sending} onClick={close}>Keep it</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {canEdit && <Button type="button" variant="outline" onClick={() => setValues(startValues(ticket))}>{again ? "Edit and send again" : "Edit"}</Button>}
          {canWithdraw && <Button type="button" variant="outline" onClick={() => setConfirming(true)}>Withdraw request</Button>}
        </div>
      )}
    </section>
  );
}
