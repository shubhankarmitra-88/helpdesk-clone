-- Ticket codes: TN-000001, TN-000002, ... made by the database, so two tickets can never get the same code.
-- Numbers can have gaps (a rolled-back insert still used its number). A code is never reused.
-- Postgres lpad() CUTS a number that is longer than the width, so from one million on the number is used as it is.
CREATE SEQUENCE ticket_code_seq AS bigint START 1 MINVALUE 1;

CREATE FUNCTION next_ticket_code() RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  n bigint := nextval('ticket_code_seq');
BEGIN
  RETURN 'TN-' || CASE WHEN n >= 1000000 THEN n::text ELSE lpad(n::text, 6, '0') END;
END
$$;

-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('WAITING_FOR_APPROVAL', 'NEEDS_CHANGES', 'APPROVED', 'PENDING_ASSIGNMENT', 'ASSIGNED', 'BEING_WORKED_ON', 'RESOLVED', 'DONE', 'WITHDRAWN', 'REJECTED');

-- CreateEnum
CREATE TYPE "Priority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "AuditEventType" AS ENUM ('CREATED', 'EDITED', 'STATUS_CHANGED', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'ROUTED', 'ASSIGNED', 'REASSIGNED', 'PRIORITY_CHANGED', 'WITHDRAWN', 'COMMENTED', 'NUDGED', 'ESCALATED');

-- CreateTable
CREATE TABLE "Ticket" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL DEFAULT next_ticket_code(),
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "priority" "Priority" NOT NULL DEFAULT 'MEDIUM',
    "status" "TicketStatus" NOT NULL,
    "extra" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "stepEnteredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "routedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "requesterId" TEXT NOT NULL,
    "approverId" TEXT,
    "assigneeId" TEXT,
    "groupId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "subCategoryId" TEXT,

    CONSTRAINT "Ticket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "type" "AuditEventType" NOT NULL,
    "fromStatus" "TicketStatus",
    "toStatus" "TicketStatus",
    "diff" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ticketId" TEXT NOT NULL,
    "actorId" TEXT,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_code_key" ON "Ticket"("code");

-- CreateIndex
CREATE INDEX "Ticket_requesterId_createdAt_idx" ON "Ticket"("requesterId", "createdAt");

-- CreateIndex
CREATE INDEX "Ticket_groupId_status_idx" ON "Ticket"("groupId", "status");

-- CreateIndex
CREATE INDEX "Ticket_approverId_status_idx" ON "Ticket"("approverId", "status");

-- CreateIndex
CREATE INDEX "Ticket_assigneeId_status_idx" ON "Ticket"("assigneeId", "status");

-- CreateIndex
CREATE INDEX "AuditEvent_ticketId_createdAt_idx" ON "AuditEvent"("ticketId", "createdAt");

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_subCategoryId_fkey" FOREIGN KEY ("subCategoryId") REFERENCES "SubCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules the database enforces itself, as a second line of defense behind the validator.
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_code_format_check" CHECK (code ~ '^TN-[0-9]{6,}$');
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_title_not_blank_check" CHECK (title ~ '\S');
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_title_length_check" CHECK (char_length(title) <= 200);
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_description_not_blank_check" CHECK (description ~ '\S');
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_description_length_check" CHECK (char_length(description) <= 9900);
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_version_check" CHECK (version >= 1);

-- The audit log is append-only: nobody (and no bug) can change or remove a row.
-- TRUNCATE is not blocked on purpose: tests use it to start clean. It needs the table owner.
CREATE FUNCTION audit_event_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'AuditEvent rows are immutable (% is not allowed)', TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END
$$;

CREATE TRIGGER "AuditEvent_immutable"
  BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION audit_event_immutable();
