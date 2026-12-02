-- One PPPoE username per ISP, and one referral commission per referred
-- customer (MitraTransaction.refKey). Fails if the database already holds
-- duplicate PPPoE usernames: run `npx tsx scripts/check-duplicates.ts` first.

-- CreateIndex (first: the only statement that can fail, on duplicate
-- usernames, so a failure leaves the database unchanged)
CREATE UNIQUE INDEX "Customer_tenantId_pppoeUser_key" ON "Customer"("tenantId", "pppoeUser");

-- AlterTable
ALTER TABLE "MitraTransaction" ADD COLUMN     "refKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "MitraTransaction_tenantId_refKey_key" ON "MitraTransaction"("tenantId", "refKey");
