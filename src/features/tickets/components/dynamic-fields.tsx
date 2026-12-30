import { controlClass, FieldError, invalid, labelClass } from "@/features/tickets/components/form-field";
import { fieldValue, type Draft, type FormCategory } from "@/features/tickets/lib/new-request";

/** The extra fields of a request type, drawn from the catalog. No field is written by hand here. */
// `form` keeps the ids apart: Next.js keeps a left page in the document, so two forms can exist at once.
export function DynamicFields({ fields, extra, errors, form = "new" }: { fields: FormCategory["fields"]; extra: Draft["extra"]; errors: Record<string, string[]>; form?: string }) {
  return fields.map((field) => {
    const name = `extra.${field.key}`;
    const id = `${form}-extra-${field.key}`;
    const common = { id, name, value: fieldValue(field, extra), required: field.required, className: controlClass, ...invalid(name, errors, form) };
    return (
      <div key={field.key}>
        <label htmlFor={id} className={labelClass}>
          {field.label} {field.required ? "*" : <span className="font-normal normal-case">· optional</span>}
        </label>
        {field.type === "select" ? (
          <select {...common} onChange={noop}>
            {field.defaultValue === undefined && <option value="">Choose…</option>}
            {field.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        ) : field.type === "textarea" ? (
          <textarea {...common} rows={4} placeholder={field.placeholder} onChange={noop} />
        ) : (
          <input {...common} type="text" placeholder={field.placeholder} onChange={noop} />
        )}
        <FieldError name={name} errors={errors} form={form} />
      </div>
    );
  });
}

// The form element reads every change (see NewRequestFields). React only needs to know the fields are controlled.
function noop() {}
