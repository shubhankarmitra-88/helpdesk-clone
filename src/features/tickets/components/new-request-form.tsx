"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { NewRequestFields } from "@/features/tickets/components/new-request-fields";
import { Button } from "@/shared/ui/button";
import {
  createSender, emptyDraft, isDirty, PRIORITY_CHOICES, selectCategory, toRequestBody,
  type Draft, type FormCategory, type PriorityChoice, type SendResult,
} from "@/features/tickets/lib/new-request";

export function changeDraft(draft: Draft, { name, value }: { name: string; value: string }): Draft {
  if (name === "categoryKey") return selectCategory(draft, value);
  if (name === "subCategoryKey" || name === "title" || name === "description") return { ...draft, [name]: value };
  if (name === "priority" && (PRIORITY_CHOICES as readonly string[]).includes(value)) return { ...draft, priority: value as PriorityChoice };
  if (name.startsWith("extra.")) return { ...draft, extra: { ...draft.extra, [name.slice("extra.".length)]: value } };
  return draft;
}

export async function submitDraft(
  send: (body: Record<string, unknown>) => Promise<SendResult>,
  draft: Draft,
  category: FormCategory | undefined,
  ui: { created(code: string): void; failed(fields: Record<string, string[]>, message: string): void },
): Promise<void> {
  const result = await send(toRequestBody(draft, category));
  if (result.kind === "created") ui.created(result.code);
  else if (result.kind === "invalid") ui.failed(result.fields, result.message);
  else if (result.kind === "error") ui.failed({}, result.message);
}

/** The errors that have no field on screen. All others are shown next to their field, so they are not repeated. */
export function unshownErrors(errors: Record<string, string[]>, category: FormCategory | undefined): [string, string[]][] {
  const shown = new Set(["categoryKey", "title", "description", "priority"]);
  if (category?.subCategories.length) shown.add("subCategoryKey");
  for (const field of category?.fields ?? []) shown.add(`extra.${field.key}`);
  return Object.entries(errors).filter(([name]) => !shown.has(name));
}

type Unloadable = {
  addEventListener(type: "beforeunload", listener: (event: { preventDefault(): void }) => void): void;
  removeEventListener(type: "beforeunload", listener: (event: { preventDefault(): void }) => void): void;
};

/**
 * Once the person has typed, the browser asks before a reload or a close. Moving inside the app needs no warning:
 * Next.js keeps the page and the draft (docs: "preserving UI state").
 */
export function warnBeforeLeaving(target: Unloadable, dirty: boolean): (() => void) | undefined {
  if (!dirty) return undefined;
  const listener = (event: { preventDefault(): void }) => event.preventDefault();
  target.addEventListener("beforeunload", listener);
  return () => target.removeEventListener("beforeunload", listener);
}

export function NewRequestForm({ catalog }: { catalog: FormCategory[] }) {
  const router = useRouter();
  const [draft, setDraft] = useState(emptyDraft);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [send] = useState(() => createSender());
  const form = useRef<HTMLFormElement>(null);
  const dirty = isDirty(draft);
  const category = catalog.find((c) => c.key === draft.categoryKey);

  useEffect(() => warnBeforeLeaving(window, dirty), [dirty]);
  // After the server refuses, go to the first field with an error.
  useEffect(() => {
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [role="radiogroup"][aria-describedby] input')?.focus();
  }, [errors]);

  // Next.js keeps this page after we leave it, so the form must be emptied by hand.
  function reset() {
    setDraft(emptyDraft());
    setErrors({});
    setMessage("");
    setSending(false);
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSending(true);
    setMessage("");
    await submitDraft(send, draft, category, {
      created(code) {
        reset();
        router.push(`/?created=${encodeURIComponent(code)}`);
      },
      failed(fields, text) {
        setErrors(fields);
        setMessage(text);
        setSending(false);
      },
    });
  }

  return (
    <form ref={form} noValidate onSubmit={onSubmit} className="space-y-5">
      {message && (
        <div role="alert" className="rounded-[10px] border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
          <p>{message}</p>
          {unshownErrors(errors, category).map(([field, list]) => <p key={field} className="text-xs">{field}: {list.join(" ")}</p>)}
        </div>
      )}
      <NewRequestFields catalog={catalog} draft={draft} errors={errors} onChange={(change) => setDraft((d) => changeDraft(d, change))} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={sending} onClick={() => { reset(); router.push("/"); }}>Discard changes</Button>
        <Button type="submit" disabled={sending}>{sending ? "Sending…" : "Submit request →"}</Button>
      </div>
    </form>
  );
}
