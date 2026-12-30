import { stripSource } from "@/shared/auth/guard-scan";

/**
 * Finds source files that change or delete tickets directly. A ticket's status and history may change only through
 * applyTransition() (src/features/tickets/server/workflow/apply.ts). Creating and reading tickets is fine.
 * It is a text scan: it looks for the Prisma calls ticket.update / updateMany / upsert / delete / deleteMany and for
 * raw SQL that updates or deletes the "Ticket" table. Comments and strings do not count (except in raw SQL).
 */

export type TicketWriteViolation = { file: string; detail: string };

const PRISMA_WRITE = /\.ticket\s*\.\s*(update|updateMany|upsert|delete|deleteMany)\s*\(/;
const RAW_SQL_WRITE = /\b(update\s+"Ticket"|delete\s+from\s+"Ticket")/i;
const isTest = (file: string) => /\.test\.(ts|tsx)$/.test(file);

export function findDirectTicketWrites(files: Readonly<Record<string, string>>, allowed: ReadonlySet<string>): TicketWriteViolation[] {
  const violations: TicketWriteViolation[] = [];
  for (const file of Object.keys(files).sort()) {
    if (allowed.has(file) || isTest(file)) continue;
    const { noComments, code } = stripSource(files[file]);
    if (PRISMA_WRITE.test(code) || RAW_SQL_WRITE.test(noComments)) {
      violations.push({ file, detail: "Tickets may be changed or deleted only through applyTransition() (src/features/tickets/server/workflow/apply.ts)." });
    }
  }
  return violations;
}
