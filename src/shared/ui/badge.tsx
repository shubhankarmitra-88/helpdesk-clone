import { cn } from "@/shared/lib/utils";

const tones = {
  red: "bg-pill-red/15 text-pill-red",
  yellow: "bg-pill-yellow/15 text-pill-yellow",
  green: "bg-pill-green/15 text-pill-green",
  purple: "bg-pill-purple/15 text-pill-purple",
  gray: "bg-muted text-muted-foreground",
} as const;

export type BadgeTone = keyof typeof tones;

export function Badge({
  tone = "yellow",
  className,
  ...props
}: React.ComponentProps<"span"> & { tone?: BadgeTone }) {
  return (
    <span
      className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold", tones[tone], className)}
      {...props}
    />
  );
}
