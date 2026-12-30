import type { Role } from "@/generated/prisma/client";

/**
 * Fake people for local development, tests and demos.
 * Emails use the reserved `.test` domain, so no mail can ever reach a real person.
 * Order matters for readability only: the seed links managers and leads in a second pass.
 */
export const DEMO_EMAIL_DOMAIN = "helpdesk.test";

export type DemoGroup = { name: string; lead: string };

export type DemoUser = {
  email: string;
  name: string;
  roles: Role[];
  manager?: string; // email of the manager
  group?: string; // group name
};

export const DEMO_GROUPS: DemoGroup[] = [
  { name: "IT Help Desk", lead: "ivan.lead@helpdesk.test" },
  { name: "DevOps", lead: "dev.lead@helpdesk.test" },
  { name: "HR", lead: "hana.lead@helpdesk.test" },
  { name: "Admin", lead: "ada.lead@helpdesk.test" },
];

export const DEMO_USERS: DemoUser[] = [
  // Platform admin
  { email: "alice.admin@helpdesk.test", name: "Alice Admin", roles: ["ADMIN", "REQUESTER"] },

  // Approver chain: requesters -> Maya -> Victor
  { email: "victor.vp@helpdesk.test", name: "Victor VP", roles: ["APPROVER", "REQUESTER"] },
  { email: "maya.manager@helpdesk.test", name: "Maya Manager", roles: ["APPROVER", "REQUESTER"], manager: "victor.vp@helpdesk.test" },

  // Requesters (no group)
  { email: "rita.requester@helpdesk.test", name: "Rita Requester", roles: ["REQUESTER"], manager: "maya.manager@helpdesk.test" },
  { email: "ravi.requester@helpdesk.test", name: "Ravi Requester", roles: ["REQUESTER"], manager: "maya.manager@helpdesk.test" },

  // IT Help Desk
  { email: "ivan.lead@helpdesk.test", name: "Ivan IT Lead", roles: ["LEAD", "RESOLVER", "REQUESTER"], group: "IT Help Desk", manager: "victor.vp@helpdesk.test" },
  { email: "ira.it@helpdesk.test", name: "Ira IT Agent", roles: ["RESOLVER", "REQUESTER"], group: "IT Help Desk", manager: "ivan.lead@helpdesk.test" },

  // DevOps
  { email: "dev.lead@helpdesk.test", name: "Dev DevOps Lead", roles: ["LEAD", "RESOLVER", "REQUESTER"], group: "DevOps", manager: "victor.vp@helpdesk.test" },
  { email: "dana.devops@helpdesk.test", name: "Dana DevOps Agent", roles: ["RESOLVER", "REQUESTER"], group: "DevOps", manager: "dev.lead@helpdesk.test" },

  // HR
  { email: "hana.lead@helpdesk.test", name: "Hana HR Lead", roles: ["LEAD", "RESOLVER", "REQUESTER"], group: "HR", manager: "victor.vp@helpdesk.test" },
  { email: "hugo.hr@helpdesk.test", name: "Hugo HR Agent", roles: ["RESOLVER", "REQUESTER"], group: "HR", manager: "hana.lead@helpdesk.test" },

  // Admin (office / facilities)
  { email: "ada.lead@helpdesk.test", name: "Ada Admin Lead", roles: ["LEAD", "RESOLVER", "REQUESTER"], group: "Admin", manager: "victor.vp@helpdesk.test" },
  { email: "arun.admin@helpdesk.test", name: "Arun Admin Agent", roles: ["RESOLVER", "REQUESTER"], group: "Admin", manager: "ada.lead@helpdesk.test" },
];
