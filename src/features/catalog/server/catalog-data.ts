import type { FieldDef } from "@/features/catalog/server/field-schema";

/**
 * The catalog of request types, copied from the reference helpdesk (docs/product/PRD.md §3.6).
 * `seedCatalog()` writes it to the database. After that, the database is the source of truth
 * (an admin can change it in step G1), so seeding never overwrites existing rows unless asked.
 *
 * Keys are stable ids used by the API and by tickets. Names can change; keys must not.
 */

export type CatalogCategory = {
  key: string;
  name: string;
  icon: string; // a lucide icon name
  position: number;
  needsApproval: boolean;
  /** Name of the resolver group that works these requests. */
  group: "IT Help Desk" | "HR";
  fields: FieldDef[];
  subCategories: { key: string; name: string }[];
};

const justification: FieldDef = { key: "justification", label: "Justification", type: "textarea", required: true, maxLength: 9900 };

export const CATALOG: CatalogCategory[] = [
  {
    key: "hardware",
    name: "Hardware Request",
    icon: "laptop",
    position: 1,
    needsApproval: true,
    group: "IT Help Desk",
    fields: [
      { key: "itemName", label: "Item name", type: "text", required: false, maxLength: 120, placeholder: "e.g. external monitor" },
      justification,
      { key: "urgency", label: "Urgency", type: "select", required: true, options: [{ value: "standard", label: "Standard" }, { value: "expedited", label: "Expedited" }], defaultValue: "standard" },
    ],
    subCategories: [
      { key: "headset", name: "Headset" },
      { key: "keyboard-mouse", name: "Keyboard / Mouse" },
      { key: "laptop", name: "Laptop" },
      { key: "monitor", name: "Monitor" },
      { key: "other-peripheral", name: "Other Peripheral" },
    ],
  },
  {
    key: "software",
    name: "Software / License Request",
    icon: "package",
    position: 2,
    needsApproval: true,
    group: "IT Help Desk",
    fields: [
      { key: "software", label: "Software / SaaS", type: "text", required: false, maxLength: 120 },
      { key: "licenseType", label: "License type", type: "select", required: false, options: [{ value: "personal", label: "Personal" }, { value: "team", label: "Team" }, { value: "floating", label: "Floating" }] },
      { key: "why", label: "Why do you need it?", type: "textarea", required: true, maxLength: 9900 },
    ],
    subCategories: [
      { key: "license-renewal", name: "License Renewal" },
      { key: "new-license", name: "New Software License" },
      { key: "plugin-extension", name: "Plugin / Extension" },
      { key: "saas-subscription", name: "SaaS Subscription" },
    ],
  },
  {
    key: "access",
    name: "System / Tool Access",
    icon: "key-round",
    position: 3,
    needsApproval: true,
    group: "IT Help Desk",
    fields: [
      { key: "system", label: "System / Tool", type: "text", required: false, maxLength: 120 },
      { key: "accessLevel", label: "Access level", type: "select", required: false, options: [{ value: "read-only", label: "Read-only" }, { value: "read-write", label: "Read/Write" }, { value: "admin", label: "Admin" }] },
      justification,
    ],
    subCategories: [
      { key: "cloud-access", name: "Cloud Access" },
      { key: "github-gitlab", name: "GitHub / GitLab" },
      { key: "internal-tooling", name: "Internal Tooling" },
      { key: "production-db", name: "Production DB" },
      { key: "vpn-profile", name: "VPN Profile" },
    ],
  },
  {
    key: "vpn",
    name: "VPN / Network",
    icon: "wifi",
    position: 4,
    needsApproval: false,
    group: "IT Help Desk",
    fields: [],
    subCategories: [
      { key: "bandwidth", name: "Bandwidth" },
      { key: "connectivity", name: "Connectivity" },
      { key: "vpn-disconnect", name: "VPN Disconnect Issue" },
      { key: "vpn-setup", name: "VPN Setup" },
      { key: "wifi", name: "WiFi" },
    ],
  },
  {
    key: "troubleshoot",
    name: "IT Troubleshoot",
    icon: "wrench",
    position: 5,
    needsApproval: false,
    group: "IT Help Desk",
    fields: [],
    subCategories: [
      { key: "crash-bsod", name: "Crash / BSOD" },
      { key: "driver-issue", name: "Driver Issue" },
      { key: "email-client", name: "Email Client" },
      { key: "laptop-slow", name: "Laptop Slow" },
      { key: "peripherals", name: "Peripherals" },
    ],
  },
  {
    key: "account",
    name: "Account / Password",
    icon: "lock",
    position: 6,
    needsApproval: false,
    group: "IT Help Desk",
    fields: [],
    subCategories: [
      { key: "account-locked", name: "Account Locked" },
      { key: "mfa-2fa", name: "MFA / 2FA" },
      { key: "password-reset", name: "Password Reset" },
      { key: "sso-issue", name: "SSO Issue" },
    ],
  },
  {
    key: "other",
    name: "Other",
    icon: "building-2",
    position: 7,
    needsApproval: false,
    group: "HR", // decided with the product owner: unclassified requests go to HR
    fields: [],
    subCategories: [],
  },
];
