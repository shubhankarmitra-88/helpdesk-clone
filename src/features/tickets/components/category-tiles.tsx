import { CategoryIcon } from "@/features/tickets/components/category-icon";
import type { FormCategory } from "@/features/tickets/lib/new-request";

/** The request types as large radio buttons. The radio itself is hidden from sight but keeps the keyboard. */
export function CategoryTiles({ catalog, selected, describedBy }: { catalog: FormCategory[]; selected: string; describedBy?: string }) {
  return (
    <div role="radiogroup" aria-labelledby="new-category-label" aria-describedby={describedBy} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {catalog.map((category) => (
        <label
          key={category.key}
          className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border bg-card px-2 py-3 text-center text-xs font-semibold hover:bg-secondary has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:outline-2 has-focus-visible:outline-ring"
        >
          <input type="radio" name="categoryKey" value={category.key} checked={selected === category.key} readOnly className="sr-only" />
          <CategoryIcon name={category.icon} size={18} />
          {category.name}
        </label>
      ))}
    </div>
  );
}
