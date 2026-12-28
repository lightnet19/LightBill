-- SumoPod Managed Payment (QRIS) as a payment gateway choice.

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "sumopodApiKey" TEXT,
ADD COLUMN     "sumopodIsProduction" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sumopodWebhookSecret" TEXT;
