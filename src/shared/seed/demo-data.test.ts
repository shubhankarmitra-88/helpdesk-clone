import { describe, expect, it } from "vitest";
import { DEMO_EMAIL_DOMAIN, DEMO_GROUPS, DEMO_USERS } from "@/shared/seed/demo-data";

const byEmail = new Map(DEMO_USERS.map((u) => [u.email, u]));

describe("demo data", () => {
  it("has unique, lowercase emails on the reserved .test domain", () => {
    const emails = DEMO_USERS.map((u) => u.email);
    expect(new Set(emails).size).toBe(emails.length);
    for (const email of emails) {
      expect(email).toBe(email.toLowerCase());
      expect(email.endsWith(`@${DEMO_EMAIL_DOMAIN}`)).toBe(true);
    }
    expect(DEMO_EMAIL_DOMAIN.endsWith(".test")).toBe(true);
  });

  it("has unique group names", () => {
    const names = DEMO_GROUPS.map((g) => g.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("every manager and group reference exists", () => {
    const groupNames = new Set(DEMO_GROUPS.map((g) => g.name));
    for (const u of DEMO_USERS) {
      if (u.manager) expect(byEmail.has(u.manager), `${u.email} manager ${u.manager}`).toBe(true);
      if (u.group) expect(groupNames.has(u.group), `${u.email} group ${u.group}`).toBe(true);
    }
  });

  it("every user has at least one role, and nobody manages themselves", () => {
    for (const u of DEMO_USERS) {
      expect(u.roles.length).toBeGreaterThan(0);
      expect(u.manager).not.toBe(u.email);
    }
  });

  it("has no loops in the reporting chain", () => {
    for (const u of DEMO_USERS) {
      const seen = new Set<string>([u.email]);
      let current = u.manager;
      while (current) {
        expect(seen.has(current), `loop at ${u.email}`).toBe(false);
        seen.add(current);
        current = byEmail.get(current)?.manager;
      }
    }
  });

  it("each group lead is a LEAD and a RESOLVER inside that same group", () => {
    for (const g of DEMO_GROUPS) {
      const lead = byEmail.get(g.lead);
      expect(lead, g.lead).toBeDefined();
      expect(lead!.group).toBe(g.name);
      expect(lead!.roles).toEqual(expect.arrayContaining(["LEAD", "RESOLVER"]));
    }
  });

  it("each group has a lead and at least one more resolver", () => {
    for (const g of DEMO_GROUPS) {
      const resolvers = DEMO_USERS.filter((u) => u.group === g.name && u.roles.includes("RESOLVER"));
      expect(resolvers.length, g.name).toBeGreaterThanOrEqual(2);
    }
  });

  it("requesters have a manager who can approve", () => {
    const requesters = DEMO_USERS.filter((u) => u.roles.length === 1 && u.roles[0] === "REQUESTER");
    expect(requesters.length).toBeGreaterThanOrEqual(2);
    for (const u of requesters) {
      expect(u.manager).toBeDefined();
      expect(byEmail.get(u.manager!)!.roles).toContain("APPROVER");
    }
  });

  it("includes exactly one platform admin path to test admin rules", () => {
    expect(DEMO_USERS.filter((u) => u.roles.includes("ADMIN"))).toHaveLength(1);
  });
});
