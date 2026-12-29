/** The id of the error text of a field, for aria-describedby. */
export const errorId = (name: string) => `new-${name.replace(".", "-")}-error`;

/** The attributes that tie a control to its error. */
export const invalid = (name: string, errors: Record<string, string[]>) =>
  errors[name] ? { "aria-invalid": true, "aria-describedby": errorId(name) } : {};

export function FieldError({ name, errors }: { name: string; errors: Record<string, string[]> }) {
  const messages = errors[name];
  if (!messages) return null;
  return <p id={errorId(name)} className="mt-1 text-xs font-medium text-red-700">{messages.join(" ")}</p>;
}

export const labelClass = "mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-muted-foreground";
export const controlClass =
  "w-full rounded-[10px] border bg-card px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ring aria-invalid:border-red-600";
