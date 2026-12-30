import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { findDirectTicketWrites } from "@/features/tickets/server/workflow/write-scan";

/**
 * Structural guard. A ticket's status (and its history) may change only through applyTransition(), which checks
 * who may do what and writes the history in the same transaction. This test fails when other code updates or
 * deletes tickets directly. To allow a new writer on purpose (for example editing the title), add its file to
 * `allowed` below and say why in the pull request.
 */
const SRC = join(process.cwd(), "src");
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

const sources: Record<string, string> = {};
for (const file of walk(SRC)) {
  const rel = relative(SRC, file).split("\\").join("/");
  if (/\.(ts|tsx)$/.test(rel) && !rel.startsWith("generated/")) sources[rel] = readFileSync(file, "utf8");
}
for (const file of walk(join(process.cwd(), "prisma"))) {
  if (/\.ts$/.test(file)) sources[`../prisma/${relative(join(process.cwd(), "prisma"), file)}`] = readFileSync(file, "utf8");
}

const allowed = new Set(["features/tickets/server/workflow/apply.ts"]);

describe("tickets are changed only through the workflow", () => {
  it("scans the real files (so this cannot pass by scanning nothing)", () => {
    expect(Object.keys(sources)).toEqual(expect.arrayContaining(["features/tickets/server/workflow/apply.ts", "features/tickets/server/workflow/transitions.ts", "../prisma/seed.ts"]));
  });

  it("has no direct update, upsert or delete of a ticket outside the allowed files", () => {
    const violations = findDirectTicketWrites(sources, allowed);
    expect(violations, violations.map((v) => `${v.file}: ${v.detail}`).join("\n")).toEqual([]);
  });

  it("keeps the allow-list real", () => {
    for (const f of allowed) expect(Object.keys(sources), `${f} no longer exists; remove it from the allow-list`).toContain(f);
  });
});
