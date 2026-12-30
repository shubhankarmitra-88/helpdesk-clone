import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Keeps the folder structure (docs/engineering/STRUCTURE.md):
 *   app/        pages and API routes only
 *   features/   one folder for each feature, with server/, components/ and lib/
 *   shared/     what every feature uses; it does not depend on a feature
 */
const ROOT = process.cwd();
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
const files = (dir: string) =>
  walk(join(ROOT, dir))
    .map((f) => relative(ROOT, f).split("\\").join("/"))
    .filter((f) => /\.(ts|tsx)$/.test(f) && !f.startsWith("src/generated/"));

const SRC = files("src");
const PLACE = /^src\/(app\/|shared\/|features\/[a-z-]+\/(server|components|lib)\/)/;
const ROOT_FILES = new Set(["src/auth.ts", "src/proxy.ts", "src/architecture.test.ts", "src/lint-rules.test.ts"]);
// The permission policy decides by ticket status. This is the only place where shared code knows a feature.
const SHARED_MAY_IMPORT = new Set(["src/shared/auth/policy.ts -> @/features/tickets/server/workflow/status"]);
const IMPORT = /\bfrom\s+["'](@\/[^"']+)["']|\bimport\(\s*["'](@\/[^"']+)["']|\bvi\.(?:do)?(?:un)?[mM]ock\(\s*["'](@\/[^"']+)["']/g;
const imports = (file: string) => [...readFileSync(join(ROOT, file), "utf8").matchAll(IMPORT)].map((m) => m[1] ?? m[2] ?? m[3]!);
const resolves = (spec: string) => ["", ".ts", ".tsx", "/index.ts"].some((end) => {
  const path = join(ROOT, "src", spec.slice(2) + end);
  return existsSync(path) && statSync(path).isFile();
});

// Twelve-factor XII: one-off tasks (migrate, seed) run in production with the same code and dependencies.
describe("admin tasks", () => {
  it("keeps their tools in dependencies, so a production install has them", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { dependencies: Record<string, string>; scripts: Record<string, string> };
    expect(Object.keys(pkg.dependencies)).toEqual(expect.arrayContaining(["prisma", "tsx"]));
    expect(pkg.scripts.release).toBe("prisma migrate deploy && tsx prisma/seed-catalog.ts");
  });
});

describe("folder structure", () => {
  it("finds the real files", () => {
    expect(SRC).toEqual(expect.arrayContaining(["src/app/layout.tsx", "src/shared/auth/policy.ts", "src/features/tickets/server/service.ts"]));
  });

  it("has every source file in app/, features/<name>/(server|components|lib)/ or shared/", () => {
    expect(SRC.filter((f) => !PLACE.test(f) && !ROOT_FILES.has(f))).toEqual([]);
  });

  it("has no shared code that depends on a feature", () => {
    const found = SRC.filter((f) => f.startsWith("src/shared/") && !/\.test\.tsx?$/.test(f))
      .flatMap((f) => imports(f).filter((s) => s.startsWith("@/features/")).map((s) => `${f} -> ${s}`));
    expect(found.filter((line) => !SHARED_MAY_IMPORT.has(line))).toEqual([]);
  });

  // The type check does not read the path inside vi.mock(). A wrong path there mocks nothing, without an error.
  it("has no @/ path that points at nothing, also inside vi.mock()", () => {
    const broken = [...SRC, ...files("e2e"), ...files("prisma")]
      .filter((f) => f !== "src/architecture.test.ts")
      .flatMap((f) => imports(f).filter((s) => !s.startsWith("@/generated/") && !resolves(s)).map((s) => `${f} -> ${s}`));
    expect(broken).toEqual([]);
  });
});
