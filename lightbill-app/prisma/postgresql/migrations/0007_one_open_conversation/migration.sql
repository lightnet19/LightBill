-- One open live-chat conversation per customer, guaranteed by the database:
-- openKey = "tenantId:customerId" while a conversation is open, null once it
-- is resolved, and unique. (Before, only an in-process lock prevented two
-- open conversations, which did not hold across several server processes.)

-- AlterTable
ALTER TABLE "ChatConversation" ADD COLUMN     "openKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "ChatConversation_openKey_key" ON "ChatConversation"("openKey");

-- Backfill: key the most recent open conversation of each customer. Older
-- duplicates stay open but unkeyed; new messages go to the keyed one.
UPDATE "ChatConversation"
SET "openKey" = "tenantId" || ':' || "customerId"
WHERE "status" = 'open'
  AND "id" = (
    SELECT c2."id" FROM "ChatConversation" c2
    WHERE c2."tenantId" = "ChatConversation"."tenantId"
      AND c2."customerId" = "ChatConversation"."customerId"
      AND c2."status" = 'open'
    ORDER BY c2."lastMessageAt" DESC, c2."id" DESC
    LIMIT 1
  );
