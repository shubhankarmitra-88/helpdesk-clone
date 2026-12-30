import { Check, X } from "lucide-react";
import type { Step } from "@/features/tickets/lib/ticket-view";
import { cn } from "@/shared/lib/utils";

const circle = {
  done: "border-pill-green bg-pill-green text-white",
  current: "border-primary bg-primary text-primary-foreground",
  stopped: "border-red-600 bg-red-600 text-white",
  upcoming: "bg-card text-muted-foreground",
} as const;

export function Stepper({ steps }: { steps: Step[] }) {
  return (
    <ol aria-label="Progress" className="flex rounded-xl border bg-card px-3 py-4">
      {steps.map((step, i) => (
        <li key={step.label} aria-current={step.state === "current" ? "step" : undefined} className="relative flex flex-1 flex-col items-center gap-2 text-center text-[11px] font-semibold">
          {i > 0 && <span aria-hidden="true" className={cn("absolute right-[calc(50%+20px)] top-3.5 h-px w-[calc(100%-40px)]", step.state === "upcoming" ? "bg-border" : "bg-pill-green")} />}
          <span className={cn("flex size-7 items-center justify-center rounded-full border", circle[step.state])}>
            {step.state === "done" ? <Check size={14} aria-hidden="true" /> : step.state === "stopped" ? <X size={14} aria-hidden="true" /> : i + 1}
          </span>
          <span className={step.state === "current" ? "text-primary" : step.state === "upcoming" ? "text-muted-foreground" : undefined}>
            {step.label}
            <span className="sr-only"> ({step.state === "done" ? "finished" : step.state === "current" ? "in progress" : step.state === "stopped" ? "stopped here" : "not started"})</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
