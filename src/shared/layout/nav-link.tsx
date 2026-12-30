"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { navClass } from "@/shared/layout/nav-class";
import { cn } from "@/shared/lib/utils";

/** A link of the side bar. It is highlighted on its own page; a ticket page belongs to "My Tickets". */
export function NavLink({ href, children }: { href: "/" | "/approvals" | "/queue"; children: React.ReactNode }) {
  const path = usePathname();
  const active = path === href || (href === "/" && path.startsWith("/tickets/") && path !== "/tickets/new");
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={cn(navClass, active && "bg-white/10")}>
      {children}
    </Link>
  );
}
