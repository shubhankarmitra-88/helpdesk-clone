import { cn } from "@/shared/lib/utils";

const variants = {
  primary: "bg-primary text-primary-foreground hover:bg-primary/90 disabled:bg-primary/50",
  outline: "border bg-card hover:bg-secondary",
  ghost: "hover:bg-secondary",
} as const;

export function Button({
  variant = "primary",
  className,
  ...props
}: React.ComponentProps<"button"> & { variant?: keyof typeof variants }) {
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-medium transition-colors",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed",
        variants[variant],
        className,
      )}
      {...props}
    />
  );
}
