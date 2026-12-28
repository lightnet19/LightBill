-- AlterTable
ALTER TABLE "ManualPaymentVerification" ADD COLUMN     "invoiceIds" TEXT;

-- AlterTable
ALTER TABLE "PaymentTransaction" ADD COLUMN     "invoiceIds" TEXT;
