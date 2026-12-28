import { describe, expect, it } from "vitest";
import { auditSources, type Violation } from "@/server/auth/guard-scan";

const opts = {
  publicPages: new Set(["app/login/page.tsx"]),
  publicRoutes: new Set(["app/api/health/route.ts"]),
  publicActionFiles: new Set(["app/login/actions.ts"]),
};
const audit = (files: Record<string, string>): Violation[] => auditSources(files, opts);

describe("pages", () => {
  it("accepts a page that calls requireUser() or getCurrentUser()", () => {
    expect(audit({ "app/(app)/page.tsx": "const u = await requireUser();", "app/(app)/b/page.tsx": "await getCurrentUser()" })).toEqual([]);
  });

  it("flags a page without a user check", () => {
    expect(audit({ "app/(app)/tickets/page.tsx": "export default function P(){ return <div/> }" })).toEqual([
      { file: "app/(app)/tickets/page.tsx", rule: "page", detail: expect.stringContaining("requireUser") },
    ]);
  });

  it("does not count a mention in a comment", () => {
    expect(audit({ "app/(app)/x/page.tsx": "// TODO requireUser()\n/* getCurrentUser() */\nexport default () => null" })).toHaveLength(1);
  });

  it("does not count a guard name that only appears inside a string or template literal", () => {
    expect(audit({ "app/(app)/a/page.tsx": 'const note = "call requireUser() here"; export default () => null' })).toHaveLength(1);
    expect(audit({ "app/(app)/b/page.tsx": "const note = `getCurrentUser()`; export default () => null" })).toHaveLength(1);
  });

  it("skips public pages", () => {
    expect(audit({ "app/login/page.tsx": "export default () => null" })).toEqual([]);
  });
});

describe("api routes", () => {
  const ok = 'export const GET = handleAuthed(async () => Response.json({}));\nexport const POST = handleAuthed(async () => Response.json({}), { can: "admin:access" });';

  it("accepts routes whose every method is wrapped in handleAuthed", () => {
    expect(audit({ "app/api/tickets/route.ts": ok })).toEqual([]);
  });

  it("flags a method wrapped in plain handle()", () => {
    expect(audit({ "app/api/x/route.ts": "export const GET = handle(async () => Response.json({}));" })).toEqual([
      { file: "app/api/x/route.ts", rule: "route", detail: expect.stringContaining("GET") },
    ]);
  });

  it.each([
    ["function declaration", "export async function POST(request: Request) { return Response.json({}) }"],
    ["sync function", "export function DELETE() { return new Response() }"],
    ["destructured handlers", "export const { GET, POST } = handlers;"],
    ["re-export", 'export { GET } from "./other";'],
    ["a plain arrow", "export const PATCH = async () => Response.json({});"],
  ])("flags %s", (_name, source) => {
    expect(audit({ "app/api/x/route.ts": source })).toHaveLength(1);
  });

  it("flags each unwrapped method, even when another method is wrapped", () => {
    const v = audit({ "app/api/x/route.ts": 'export const GET = handleAuthed(async () => Response.json({}));\nexport async function POST() { return Response.json({}) }' });
    expect(v).toHaveLength(1);
    expect(v[0].detail).toContain("POST");
    expect(v[0].detail).not.toContain("GET");
  });

  it("does not count handleAuthed that only appears in a comment or a string", () => {
    expect(audit({ "app/api/x/route.ts": '// export const GET = handleAuthed(\nexport async function GET() { return Response.json("handleAuthed(") }' })).toHaveLength(1);
  });

  it("accepts handleAuthed with generic type arguments (dynamic routes use them)", () => {
    const src = [
      'export const GET = handleAuthed<{ params: Promise<{ code: string }> }>(async () => Response.json({}));',
      'export const PATCH = handleAuthed<RouteContext<"/api/tickets/[code]">>(async () => Response.json({}), { can: "admin:access" });',
      "export const DELETE =\n  handleAuthed(\n    async () => Response.json({}),\n  );",
    ].join("\n");
    expect(audit({ "app/api/tickets/[code]/route.ts": src })).toEqual([]);
  });

  it("skips public routes, and files with no HTTP methods", () => {
    expect(audit({ "app/api/health/route.ts": "export const GET = handle(async () => Response.json({}));" })).toEqual([]);
    expect(audit({ "app/api/x/route.ts": "export const dynamic = 'force-dynamic';" })).toEqual([]);
  });
});

describe("server action files", () => {
  const act = (body: string) => `"use server";\n${body}`;

  it("flags a server action file without a user check", () => {
    expect(audit({ "app/(app)/tickets/actions.ts": act("export async function createTicket() {}") })).toEqual([
      { file: "app/(app)/tickets/actions.ts", rule: "action", detail: expect.stringContaining("requireUser") },
    ]);
  });

  it("accepts one that checks the user", () => {
    expect(audit({ "app/(app)/tickets/actions.ts": act("export async function a() { await requireUser(); }") })).toEqual([]);
  });

  it("skips public action files and files that are not server actions", () => {
    expect(audit({ "app/login/actions.ts": act("export async function googleSignIn() {}") })).toEqual([]);
    expect(audit({ "app/(app)/x/helpers.ts": "export async function a() {}" })).toEqual([]);
  });

  it("finds the directive after a leading comment, such as a license header", () => {
    expect(audit({ "app/a/actions.ts": '/* Copyright Digit88 */\n// header\n"use server";\nexport async function a() {}' })).toHaveLength(1);
  });

  it("recognizes single quotes and ignores 'use server' that is only inside a comment", () => {
    expect(audit({ "app/a/actions.ts": "'use server'\nexport async function a() {}" })).toHaveLength(1);
    expect(audit({ "app/a/actions.ts": "// 'use server'\nexport async function a() {}" })).toEqual([]);
  });
});

describe("the audit as a whole", () => {
  it("reports every violation across files", () => {
    const v = audit({
      "app/(app)/a/page.tsx": "export default () => null",
      "app/api/b/route.ts": "export async function GET() {}",
      "app/(app)/c/actions.ts": '"use server"\nexport async function c() {}',
      "app/(app)/ok/page.tsx": "await requireUser()",
    });
    expect(v.map((x) => x.rule).sort()).toEqual(["action", "page", "route"]);
  });

  it("returns nothing for no files", () => {
    expect(audit({})).toEqual([]);
  });
});
