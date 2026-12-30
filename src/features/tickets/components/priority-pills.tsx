import { PRIORITY_CHOICES, type PriorityChoice } from "@/features/tickets/lib/new-request";
import { PRIORITY_LABEL } from "@/features/tickets/lib/ticket-labels";

export function PriorityPills({ selected, describedBy }: { selected: PriorityChoice; describedBy?: string }) {
  return (
    <div role="radiogroup" aria-labelledby="new-priority-label" aria-describedby={describedBy} className="flex flex-wrap gap-2">
      {PRIORITY_CHOICES.map((priority) => (
        <label
          key={priority}
          className="cursor-pointer rounded-full border bg-card px-4 py-1.5 text-xs font-semibold has-checked:border-primary has-checked:bg-primary/10 has-focus-visible:outline-2 has-focus-visible:outline-ring"
        >
          <input type="radio" name="priority" value={priority} checked={selected === priority} readOnly className="sr-only" />
          {PRIORITY_LABEL[priority]}
        </label>
      ))}
    </div>
  );
}
