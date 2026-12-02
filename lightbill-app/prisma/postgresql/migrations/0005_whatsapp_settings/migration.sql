-- WhatsApp gateway settings per ISP. They were kept in memory only and
-- lost on every restart. waApiKey is encrypted by the Prisma extension.

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "waApiKey" TEXT,
ADD COLUMN     "waApiUrl" TEXT,
ADD COLUMN     "waBlastConfig" TEXT,
ADD COLUMN     "waBotEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "waGatewayMode" TEXT NOT NULL DEFAULT 'local',
ADD COLUMN     "waPhoneNumber" TEXT;
