-- Bank account for manual transfers, shown to customers next to their bill.

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "manualTransferInfo" TEXT;
