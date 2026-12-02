-- WhatsApp gateway settings per ISP. They were kept in memory only and
-- lost on every restart. waApiKey is encrypted by the Prisma extension.

-- AlterTable (ADD COLUMN instead of rebuilding Tenant, which holds every ISP secret)
ALTER TABLE "Tenant" ADD COLUMN "waGatewayMode" TEXT NOT NULL DEFAULT 'local';
ALTER TABLE "Tenant" ADD COLUMN "waApiUrl" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "waApiKey" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "waPhoneNumber" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "waBotEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Tenant" ADD COLUMN "waBlastConfig" TEXT;
