import { describe, expect, it } from "vitest";
import { findDirectTicketWrites } from "@/features/tickets/server/workflow/write-scan";

const allowed = new Set(["features/tickets/server/workflow/apply.ts"]);
const scan = (files: Record<string, string>) => findDirectTicketWrites(files, allowed);

describe("findDirectTicketWrites", () => {
  it.each([
    ["update", "await db.ticket.update({ where: { id }, data: { status: 'DONE' } });"],
    ["updateMany", "await tx.ticket.updateMany({ where: {}, data: { title: 'x' } });"],
    ["upsert", "await db.ticket.upsert({ where: { id }, create, update });"],
    ["delete", "await db.ticket.delete({ where: { id } });"],
    ["deleteMany", "await prisma.ticket.deleteMany();"],
    ["a call split over lines", "await db.ticket\n  .update({ where: { id } });"],
    ["a call with spaces before the bracket", "await db.ticket.update   ({ where: { id } });"],
  ])("flags %s", (_name, source) => {
    expect(scan({ "features/tickets/server/edit.ts": source })).toEqual([{ file: "features/tickets/server/edit.ts", detail: expect.stringContaining("applyTransition") }]);
  });

  it("flags raw SQL that updates or deletes tickets", () => {
    expect(scan({ "shared/server/x.ts": 'await db.$executeRaw`UPDATE "Ticket" SET status = \'DONE\'`;' })).toHaveLength(1);
    expect(scan({ "shared/server/x.ts": "await db.$executeRawUnsafe('delete from \"Ticket\"');" })).toHaveLength(1);
    expect(scan({ "shared/server/x.ts": 'await db.$executeRawUnsafe(`UPDATE   "Ticket" SET title = $1`);' })).toHaveLength(1);
  });

  it("allows creating and reading tickets", () => {
    const source = "await db.ticket.create({ data }); await db.ticket.findMany(); await db.ticket.findUnique({}); await db.ticket.count(); await db.ticket.findFirstOrThrow({});";
    expect(scan({ "features/tickets/server/service.ts": source })).toEqual([]);
  });

  it("allows other tables that have update or delete", () => {
    expect(scan({ "shared/server/x.ts": "await db.user.update({}); await db.category.deleteMany(); await db.ticketLike.update({});" })).toEqual([]);
    expect(scan({ "shared/server/x.ts": 'await db.$executeRaw`UPDATE "User" SET name = 1`; await db.$executeRaw`UPDATE "TicketWatcher" SET x = 1`;' })).toEqual([]);
  });

  it("does not count a mention in a comment or a string", () => {
    expect(scan({ "shared/server/x.ts": "// db.ticket.update({})\n/* db.ticket.delete() */\nconst note = 'db.ticket.updateMany()';" })).toEqual([]);
  });

  it("skips the files that are allowed to write", () => {
    expect(scan({ "features/tickets/server/workflow/apply.ts": "await tx.ticket.updateMany({});" })).toEqual([]);
  });

  it("skips test files", () => {
    expect(scan({ "features/tickets/server/schema.integration.test.ts": "await db.ticket.update({});", "shared/server/x.test.tsx": "await db.ticket.delete({});" })).toEqual([]);
  });

  it("reports every file with a problem, once each, in order", () => {
    const files = { "shared/server/c.ts": "db.ticket.update({});", "shared/server/a.ts": "db.ticket.upsert({});", "shared/server/b.ts": "db.ticket.update({}); db.ticket.delete({});" };
    expect(scan(files).map((v) => v.file)).toEqual(["shared/server/a.ts", "shared/server/b.ts", "shared/server/c.ts"]);
  });

  it("returns nothing for no files", () => {
    expect(scan({})).toEqual([]);
  });
});
