-- Collector cash ledger, commission per staff member, and which payments must be handed over.
ALTER TABLE "Tenant" ADD COLUMN "cashMethods" TEXT NOT NULL DEFAULT 'tunai';
ALTER TABLE "Staff" ADD COLUMN "commissionType" TEXT;
ALTER TABLE "Staff" ADD COLUMN "commissionValue" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "Staff" ADD COLUMN "commissionPayout" TEXT NOT NULL DEFAULT 'payroll';

CREATE TABLE "CashEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "invoiceId" TEXT,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CashEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CashEntry_tenantId_staffId_idx" ON "CashEntry"("tenantId", "staffId");
ALTER TABLE "CashEntry" ADD CONSTRAINT "CashEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CashEntry" ADD CONSTRAINT "CashEntry_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;
