import { CategoryTiles } from "@/features/tickets/components/category-tiles";
import { DynamicFields } from "@/features/tickets/components/dynamic-fields";
import { controlClass, errorId, FieldError, invalid, labelClass } from "@/features/tickets/components/form-field";
import { PriorityPills } from "@/features/tickets/components/priority-pills";
import type { Draft, FormCategory } from "@/features/tickets/lib/new-request";

type Change = { name: string; value: string };

/** The fields of the form, as pure markup from the draft. One change handler for the whole group. */
export function NewRequestFields({ catalog, draft, errors, onChange }: {
  catalog: FormCategory[];
  draft: Draft;
  errors: Record<string, string[]>;
  onChange: (change: Change) => void;
}) {
  const category = catalog.find((c) => c.key === draft.categoryKey);
  const described = (name: string) => (errors[name] ? errorId(name) : undefined);

  return (
    <div className="space-y-5" onChange={(event) => onChange(event.target as unknown as Change)}>
      <div>
        <p id="new-category-label" className={labelClass}>Category *</p>
        <CategoryTiles catalog={catalog} selected={draft.categoryKey} describedBy={described("categoryKey")} />
        <FieldError name="categoryKey" errors={errors} />
      </div>

      {category && category.subCategories.length > 0 && (
        <div>
          <p id="new-sub-label" className={labelClass}>Sub-category *</p>
          <div role="radiogroup" aria-labelledby="new-sub-label" aria-describedby={described("subCategoryKey")} className="flex flex-wrap gap-2">
            {category.subCategories.map((sub) => (
              <label key={sub.key} className="cursor-pointer rounded-full border bg-card px-3 py-1.5 text-xs font-semibold has-checked:border-primary has-checked:bg-primary/10 has-focus-visible:outline-2 has-focus-visible:outline-ring">
                <input type="radio" name="subCategoryKey" value={sub.key} checked={draft.subCategoryKey === sub.key} readOnly className="sr-only" />
                {sub.name}
              </label>
            ))}
          </div>
          <FieldError name="subCategoryKey" errors={errors} />
        </div>
      )}

      {category?.needsApproval && (
        <p role="note" className="rounded-[10px] border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
          This request needs approval before the team starts work on it.
        </p>
      )}

      <div className="space-y-5 rounded-xl border bg-card p-4">
        <div>
          <label htmlFor="new-title" className={labelClass}>Title *</label>
          <input id="new-title" name="title" type="text" required value={draft.title} onChange={noop} placeholder="Brief summary of the issue or request" className={controlClass} {...invalid("title", errors)} />
          <FieldError name="title" errors={errors} />
        </div>
        <div>
          <label htmlFor="new-description" className={labelClass}>Describe it — in your own words *</label>
          <textarea id="new-description" name="description" rows={5} required value={draft.description} onChange={noop} placeholder="Steps to reproduce, expected behaviour, what you've tried…" className={controlClass} {...invalid("description", errors)} />
          <FieldError name="description" errors={errors} />
        </div>
        <div>
          <p id="new-priority-label" className={labelClass}>Priority</p>
          <PriorityPills selected={draft.priority} describedBy={described("priority")} />
          <FieldError name="priority" errors={errors} />
        </div>
        {category && <DynamicFields fields={category.fields} extra={draft.extra} errors={errors} />}
      </div>
    </div>
  );
}

// The wrapper reads every change. React only needs to know the fields are controlled.
function noop() {}
