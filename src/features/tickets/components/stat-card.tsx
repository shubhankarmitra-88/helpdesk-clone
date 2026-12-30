import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";

const tones = {
  yellow: "bg-pill-yellow/15 text-pill-yellow",
  purple: "bg-pill-purple/15 text-pill-purple",
  green: "bg-pill-green/15 text-pill-green",
} as const;

/** One of the three numbers at the top of the home page. */
export function StatCard({ label, value, tone, icon }: { label: string; value: number; tone: keyof typeof tones; icon: ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-3.5">
      <span className={cn("flex h-7 w-7 items-center justify-center rounded-lg", tones[tone])}>{icon}</span>
      <div className="mt-3 font-mono text-2xl leading-none">{value}</div>
      <div className="mt-1.5 text-xs font-semibold text-muted-foreground">{label}</div>
    </div>
  );
}
