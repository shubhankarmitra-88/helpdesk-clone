import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { cn } from "@/shared/lib/utils";

const button = "inline-flex items-center gap-1 rounded-lg border bg-card px-3 py-1.5 text-sm";

function Step({ href, children }: { href: string | null; children: React.ReactNode }) {
  if (href === null) return <span aria-disabled="true" className={cn(button, "cursor-not-allowed text-muted-foreground opacity-60")}>{children}</span>;
  return <Link href={href} className={cn(button, "hover:bg-secondary")}>{children}</Link>;
}

/** "Showing 21–40 of 57", then Prev, the page number and Next. A step with no page is shown, but disabled. */
export function Pagination({ range, page, prevHref, nextHref }: { range: { from: number; to: number; total: number }; page: number; prevHref: string | null; nextHref: string | null }) {
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-3.5 py-2.5 text-sm">
      <p>
        Showing <b>{`${range.from}–${range.to}`}</b> of <b>{range.total}</b>
      </p>
      <div className="flex items-center gap-3">
        <Step href={prevHref}><ChevronLeft size={14} aria-hidden="true" /> Prev</Step>
        <span className="text-muted-foreground">{`Page ${page}`}</span>
        <Step href={nextHref}>Next <ChevronRight size={14} aria-hidden="true" /></Step>
      </div>
    </nav>
  );
}
