"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { formToHref } from "@/features/tickets/lib/home-params";

/** What the form fields should show: the filters of the address. Empty text means "not set". */
export type FilterValues = { status: string; category: string; priority: string; q: string };

/** A SELECT that changes applies at once. Typing in the search box does not (it waits for Enter or the button). */
export function handleFilterChange(event: { target: { tagName: string }; currentTarget: { requestSubmit(): void } }): void {
  if (event.target.tagName === "SELECT") event.currentTarget.requestSubmit();
}

/** Goes to a clean address (empty fields dropped, back to page 1) without reloading the page. */
export function handleFilterSubmit(router: { push(href: string): void }, event: { preventDefault(): void; currentTarget: HTMLFormElement }): void {
  event.preventDefault();
  router.push(formToHref(Object.fromEntries(new FormData(event.currentTarget))));
}

/**
 * The fields keep what the user typed (React does not reset a field when its default value changes). After the address
 * changes by other means ("Clear filters", the Back button, a link), the fields must show the filters of the address,
 * or the list and the form would disagree. Only a field that differs is changed (setting a value moves the cursor).
 */
export function syncFormValues(form: { elements: { namedItem(name: string): unknown } }, values: FilterValues): void {
  for (const [name, value] of Object.entries(values)) {
    const field = form.elements.namedItem(name) as { value: string } | null;
    if (field && field.value !== value) field.value = value;
  }
}

/**
 * The form of the filter bar. It works without JavaScript (a plain GET form to "/"). With JavaScript it is nicer:
 * a select applies at once, the address is clean, the page is not reloaded, and the fields follow the address.
 */
export function FilterForm({ values, children, ...props }: React.ComponentProps<"form"> & { values: FilterValues }) {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const { status, category, priority, q } = values;
  useEffect(() => {
    if (ref.current) syncFormValues(ref.current, { status, category, priority, q });
  }, [status, category, priority, q]);

  return (
    <form ref={ref} {...props} onChange={handleFilterChange} onSubmit={(event) => handleFilterSubmit(router, event)}>
      {children}
    </form>
  );
}
