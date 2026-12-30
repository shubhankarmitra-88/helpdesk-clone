import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient, User } from "@/generated/prisma/client";
import { seedCatalog } from "@/features/catalog/server/seed";
import type { PolicyUser } from "@/shared/auth/policy";
import { createDb } from "@/shared/server/db";
import { MailError, type Mail } from "@/shared/server/mail";
import { resetDb } from "@/shared/testing/reset-db";

vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }) }));
const { sendDueEmails } = await import("@/features/notifications/server/outbox");
const { createTicket } = await import("@/features/tickets/server/service");

const url = process.env.TEST_DATABASE_URL;
const T0 = new Date("2026-12-10T10:00:00.000Z");
const later = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

describe.skipIf(!url)("sendDueEmails (integration)", () => {
  let db: PrismaClient;
  let mgr: User;
  let req: User;
  const actor = (x: User): PolicyUser => ({ id: x.id, roles: x.roles, groupId: x.groupId, active: x.active });
  const sent: Mail[] = [];
  const ok = { send: async (mail: Mail) => void sent.push(mail) };
  const failing = (permanent: boolean) => ({ send: async () => { throw new MailError("Maileroo answered 500: busy", permanent); } });
  const run = (mailer = ok, now = T0) => sendDueEmails(db, mailer, { now, appUrl: "https://desk.example.com" });
  const row = () => db.notification.findFirstOrThrow({ where: { userId: mgr.id } });
  const raise = () => createTicket(db, actor(req), { categoryKey: "hardware", subCategoryKey: "laptop", title: "New laptop", description: "SECRET-TEXT", extra: { justification: "j" } }, { now: T0 });

  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(async () => {
    sent.length = 0;
    await resetDb(db);
    await seedCatalog(db);
    mgr = await db.user.create({ data: { email: "mgr@x.example.com", name: "Mgr", roles: ["APPROVER", "REQUESTER"] } });
    req = await db.user.create({ data: { email: "req@x.example.com", name: "Req", roles: ["REQUESTER"], managerId: mgr.id } });
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  it("sends one email with the number, what happened and a link, and sends it once", async () => {
    const { ticket } = await raise();
    expect(await run()).toEqual({ sent: 1, failed: 0, skipped: 0 });
    expect(sent).toEqual([{ to: { address: "mgr@x.example.com", name: "Mgr" }, subject: `${ticket.code} waits for your approval`, text: expect.any(String) }]);
    const link = /https:\/\/desk\.example\.com\/a\/([A-Za-z0-9_-]{43})\n/.exec(sent[0]!.text);
    expect(sent[0]!.text).toBe(`${ticket.code}: New laptop\nThis request waits for your approval.\n\nApprove (no sign-in, works once, 72 hours):\n${link![0]}Open it, to reject or to ask for changes: https://desk.example.com/tickets/${ticket.code}\n`);
    expect(sent[0]!.text).not.toContain("SECRET-TEXT");
    expect(await db.approvalLink.findMany()).toMatchObject([{ approverId: mgr.id, usedAt: null }]);
    expect(await run(ok, later(60))).toEqual({ sent: 0, failed: 0, skipped: 0 });
    expect((await row()).emailSentAt).toEqual(T0);
  });

  it("two workers at the same moment send it once", async () => {
    await raise();
    await Promise.all([run(), run(), run()]);
    expect(sent).toHaveLength(1);
  });

  it("tries again after 1, 5, 30 and 30 minutes, then gives up", async () => {
    await raise();
    let at = 0;
    for (const wait of [1, 5, 30, 30]) {
      expect(await run(failing(false), later(at))).toMatchObject({ failed: 1 });
      expect((await row()).emailDueAt).toEqual(later(at + wait));
      expect(await run(failing(false), later(at + wait - 0.5))).toMatchObject({ failed: 0 });
      at += wait;
    }
    await run(failing(false), later(at));
    expect(await row()).toMatchObject({ emailDueAt: null, emailAttempts: 5, emailSentAt: null, emailError: "Maileroo answered 500: busy" });
  });

  it("does not try again when the email itself is refused", async () => {
    await raise();
    await run(failing(true));
    expect(await row()).toMatchObject({ emailDueAt: null, emailAttempts: 1 });
  });

  it("does not send old news, to a test address, to an inactive person, or about a request they can no longer see", async () => {
    const cases: [string, () => Promise<unknown>, Date][] = [
      ["older than a day", async () => {}, later(24 * 60 + 1)],
      ["reserved address", () => db.user.update({ where: { id: mgr.id }, data: { email: "maya@helpdesk.test" } }), T0],
      ["inactive", () => db.user.update({ where: { id: mgr.id }, data: { active: false } }), T0],
      ["no longer allowed", () => db.ticket.updateMany({ data: { approverId: null } }), T0],
    ];
    for (const [name, change, now] of cases) {
      await db.user.update({ where: { id: mgr.id }, data: { email: "mgr@x.example.com", active: true } });
      await db.notification.deleteMany();
      await raise();
      await change();
      expect(await run(ok, now), name).toEqual({ sent: 0, failed: 0, skipped: 1 });
      expect((await row()).emailDueAt, name).toBeNull();
    }
    expect(sent).toEqual([]);
  });

  it("puts no approval link in other emails", async () => {
    await raise();
    await db.notification.updateMany({ data: { type: "COMMENT" } });
    await run();
    expect(sent[0]!.text).not.toContain("/a/");
    expect(await db.approvalLink.count()).toBe(0);
  });

  it("queues no email for the team queue", async () => {
    const it = await db.group.findUniqueOrThrow({ where: { name: "IT Help Desk" } });
    await db.user.create({ data: { email: "staff@x.example.com", name: "Staff", roles: ["RESOLVER"], groupId: it.id } });
    await createTicket(db, actor(req), { categoryKey: "vpn", subCategoryKey: "wifi", title: "t", description: "d" }, { now: T0 });
    expect(await db.notification.count()).toBe(1);
    expect(await run()).toEqual({ sent: 0, failed: 0, skipped: 0 });
  });
});
