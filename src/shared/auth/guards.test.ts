import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { auditSources } from "@/shared/auth/guard-scan";

/**
 * Structural guard. A layout cannot protect its pages: Next.js renders them separately, so a page still runs
 * (and can fetch data) even when the layout redirects. So:
 * - every page calls requireUser() / getCurrentUser() itself,
 * - every API route exports each HTTP method through handleAuthed() (401 for anonymous users, optional permission),
 * - every server action file checks the user.
 * This test fails when someone adds one that does not. The scanner itself is tested in guard-scan.test.ts.
 */
const SRC = join(process.cwd(), "src");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const sources: Record<string, string> = {};
for (const file of walk(SRC)) {
  const rel = relative(SRC, file).split("\\").join("/");
  if (!/\.(ts|tsx)$/.test(rel) || /\.test\.(ts|tsx)$/.test(rel) || rel.startsWith("generated/")) continue;
  sources[rel] = readFileSync(file, "utf8");
}

// Public on purpose. Keep these lists short. Each entry must exist (checked below).
const publicPages = new Set(["app/login/page.tsx", "app/a/[token]/page.tsx"]);
const publicRoutes = new Set(["app/api/health/route.ts", "app/api/auth/[...nextauth]/route.ts", "app/api/email-approval/route.ts"]);
const publicActionFiles = new Set(["app/login/actions.ts", "app/(app)/actions.ts"]);

describe("every page, API route and server action checks the user", () => {
  it("finds the real files (so this test cannot pass by scanning nothing)", () => {
    expect(Object.keys(sources)).toEqual(
      expect.arrayContaining(["app/(app)/page.tsx", "app/(app)/design/page.tsx", "app/login/page.tsx", "app/api/health/route.ts", "app/login/actions.ts"]),
    );
  });

  it("has no page, route or server action without the guard", () => {
    const violations = auditSources(sources, { publicPages, publicRoutes, publicActionFiles });
    expect(violations, violations.map((v) => `${v.file}: ${v.detail}`).join("\n")).toEqual([]);
  });

  it("keeps the public allow-lists small and real", () => {
    for (const f of [...publicPages, ...publicRoutes, ...publicActionFiles]) {
      expect(Object.keys(sources), `${f} no longer exists; remove it from the allow-list`).toContain(f);
    }
  });
});
