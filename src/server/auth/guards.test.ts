import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Structural guard. A layout cannot protect its pages: Next.js renders them separately, so a page
 * still runs (and can fetch data) even when the layout redirects. Every page and API route must
 * check the user itself. This test fails when someone adds one that does not.
 */
const SRC = join(process.cwd(), "src");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
const files = walk(join(SRC, "app")).map((f) => relative(SRC, f).split("\\").join("/"));

// Pages that are public on purpose.
const PUBLIC_PAGES = new Set(["app/login/page.tsx"]);
// Routes that are public on purpose (the proxy also lets these through).
const PUBLIC_ROUTES = new Set(["app/api/health/route.ts", "app/api/auth/[...nextauth]/route.ts"]);

const GUARD = /\b(requireUser|getCurrentUser)\s*\(/;
const read = (f: string) => readFileSync(join(SRC, f), "utf8");

describe("every page and API route checks the user", () => {
  const pages = files.filter((f) => /(^|\/)page\.tsx$/.test(f) && !PUBLIC_PAGES.has(f));
  const routes = files.filter((f) => /(^|\/)route\.ts$/.test(f) && !PUBLIC_ROUTES.has(f));

  it("finds the pages (so this test cannot pass by scanning nothing)", () => {
    expect(pages).toEqual(expect.arrayContaining(["app/(app)/page.tsx", "app/(app)/design/page.tsx"]));
    expect(files).toContain("app/login/page.tsx");
  });

  it.each(pages)("page %s calls requireUser()", (file) => {
    expect(read(file)).toMatch(GUARD);
  });

  it.each(routes.length ? routes : ["(none yet)"])("route %s checks the user", (file) => {
    if (file === "(none yet)") return;
    expect(read(file)).toMatch(GUARD);
  });

  it("keeps the public allow-lists small and real", () => {
    for (const f of [...PUBLIC_PAGES, ...PUBLIC_ROUTES]) expect(files, `${f} no longer exists; remove it from the allow-list`).toContain(f);
  });
});
