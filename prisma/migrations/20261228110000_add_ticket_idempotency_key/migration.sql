-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "idempotencyKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_requesterId_idempotencyKey_key" ON "Ticket"("requesterId", "idempotencyKey");


-- A key is 1 to 128 characters of letters, digits and _ . : - (it is stored and compared as is, so no spaces or quotes).
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_idempotency_key_format_check" CHECK ("idempotencyKey" ~ '^[A-Za-z0-9_.:-]{1,128}$');
