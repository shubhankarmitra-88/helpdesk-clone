import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

/**
 * Tests the lint rules themselves. In ESLint's flat config, two blocks that set the same rule for the same files
 * REPLACE each other, so adding a rule can silently switch another one off. This test lints sample code at
 * virtual paths and checks which messages appear.
 */
const eslint = new ESLint({ cwd: process.cwd() });

async function messages(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((m) => m.severity === 2).map((m) => m.message);
}

const ROLE = "Do not check roles";
const COMPUTED = "breaks for names like __proto__";
const HOOK = "Test hooks must use a block body";
const LIKE = "Do not write contains/startsWith/endsWith";

const roleCheck = 'export const f = (user: { roles: string[] }) => user.roles.includes("ADMIN");\n';
const roleIndex = "export const f = (user: { roles: string[] }) => user.roles[0];\n";
const computedAssign = "export const f = (m: Record<string, string[]>, k: string) => (m[k] ??= []).push('x');\n";
const rawLike = "export const where = (q: string) => ({ title: { contains: q, mode: 'insensitive' } });\n";
const rawStartsWith = "export const where = (q: string) => ({ title: { startsWith: q } });\n";
const hook = 'import { beforeEach } from "vitest";\nconst f = () => 1;\nbeforeEach(() => f());\n';

describe("lint rules (they must all be active together)", () => {
  it("bans role checks in normal source files", async () => {
    expect((await messages(roleCheck, "src/shared/server/x.ts")).some((m) => m.includes(ROLE))).toBe(true);
    expect((await messages(roleIndex, "src/app/x.tsx")).some((m) => m.includes("Do not read roles by index"))).toBe(true);
  });

  it("bans obj[name] ??= ... in normal source files", async () => {
    expect((await messages(computedAssign, "src/shared/server/x.ts")).some((m) => m.includes(COMPUTED))).toBe(true);
  });

  it("reports BOTH when both appear in one file (neither rule hides the other)", async () => {
    const both = await messages(roleCheck + computedAssign, "src/shared/server/x.ts");
    expect(both.some((m) => m.includes(ROLE))).toBe(true);
    expect(both.some((m) => m.includes(COMPUTED))).toBe(true);
  });

  it("allows role checks in the permission policy, but still bans obj[name] ??= there", async () => {
    expect((await messages(roleCheck, "src/shared/auth/policy.ts")).some((m) => m.includes(ROLE))).toBe(false);
    expect((await messages(computedAssign, "src/shared/auth/policy.ts")).some((m) => m.includes(COMPUTED))).toBe(true);
  });

  it("allows role checks and obj[name] ??= in test files, and still checks test hooks", async () => {
    expect(await messages(roleCheck + computedAssign, "src/shared/server/x.test.ts")).toEqual([]);
    expect((await messages(hook, "src/shared/server/x.test.ts")).some((m) => m.includes(HOOK))).toBe(true);
  });

  it("bans test hooks with an expression body in .tsx tests as well", async () => {
    expect((await messages(hook, "src/components/x.test.tsx")).some((m) => m.includes(HOOK))).toBe(true);
  });

  it("applies the ??= rule to the scripts folder too", async () => {
    expect((await messages(computedAssign.replace(": Record<string, string[]>", "").replace(": string", ""), "scripts/x.mjs")).some((m) => m.includes(COMPUTED))).toBe(true);
  });

  it("does not flag a plain ??= on a variable or a fixed property", async () => {
    const sample = "export const f = (a: number | undefined, o: { b?: number }) => {\n  a ??= 1;\n  o.b ??= 2;\n  return [a, o];\n};\n";
    expect(await messages(sample, "src/shared/server/x.ts")).toEqual([]);
  });

  it("bans a raw contains / startsWith / endsWith in normal source files (Prisma does not escape % and _): use ilike()", async () => {
    expect((await messages(rawLike, "src/shared/server/x.ts")).some((m) => m.includes(LIKE))).toBe(true);
    expect((await messages(rawStartsWith, "src/shared/server/x.ts")).some((m) => m.includes(LIKE))).toBe(true);
    expect((await messages("export const w = { endsWith: 'x' };\n", "src/app/x.tsx")).some((m) => m.includes(LIKE))).toBe(true);
  });

  it("allows it only in like.ts (the helper) and in tests", async () => {
    expect((await messages(rawLike, "src/features/tickets/server/like.ts")).some((m) => m.includes(LIKE))).toBe(false);
    expect((await messages(rawLike, "src/shared/server/x.test.ts")).some((m) => m.includes(LIKE))).toBe(false);
  });

  it("the like rule does not hide the others, and the others do not hide it", async () => {
    const all = await messages(roleCheck + computedAssign + rawLike, "src/shared/server/x.ts");
    for (const expected of [ROLE, COMPUTED, LIKE]) expect(all.some((m) => m.includes(expected)), expected).toBe(true);
    expect((await messages(rawLike, "src/shared/auth/policy.ts")).some((m) => m.includes(LIKE))).toBe(true);
    const inHelper = await messages(roleCheck + computedAssign, "src/features/tickets/server/like.ts");
    expect(inHelper.some((m) => m.includes(ROLE))).toBe(true); // the helper file still gets the other rules
    expect(inHelper.some((m) => m.includes(COMPUTED))).toBe(true);
  });
});
