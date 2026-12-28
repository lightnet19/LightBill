-- SumoPod Managed Payment (QRIS) as a payment gateway choice.

-- AlterTable (ADD COLUMN instead of rebuilding Tenant, which holds every ISP secret)
ALTER TABLE "Tenant" ADD COLUMN "sumopodApiKey" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "sumopodWebhookSecret" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "sumopodIsProduction" BOOLEAN NOT NULL DEFAULT false;
