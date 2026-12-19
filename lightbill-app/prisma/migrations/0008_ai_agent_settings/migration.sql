-- Per-ISP settings of the WhatsApp AI agent. aiApiKey is encrypted by the
-- Prisma extension. The agent is off by default: the number-menu bot keeps
-- answering until an ISP switches it on.

-- AlterTable (ADD COLUMN instead of rebuilding Tenant, which holds every ISP secret)
ALTER TABLE "Tenant" ADD COLUMN "aiAgentEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Tenant" ADD COLUMN "aiProvider" TEXT NOT NULL DEFAULT 'openai';
ALTER TABLE "Tenant" ADD COLUMN "aiModel" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "aiApiKey" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "aiPersonaName" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "aiInfo" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "aiHourlyLimit" INTEGER NOT NULL DEFAULT 20;
ALTER TABLE "Tenant" ADD COLUMN "aiDailyLimit" INTEGER NOT NULL DEFAULT 1000;
