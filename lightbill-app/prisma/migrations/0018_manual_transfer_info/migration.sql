-- Bank account for manual transfers, shown to customers next to their bill.

ALTER TABLE "Tenant" ADD COLUMN "manualTransferInfo" TEXT;
