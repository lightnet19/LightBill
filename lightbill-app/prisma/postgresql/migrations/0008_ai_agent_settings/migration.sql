-- Per-ISP settings of the WhatsApp AI agent. aiApiKey is encrypted by the
-- Prisma extension. The agent is off by default: the number-menu bot keeps
-- answering until an ISP switches it on.

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "aiAgentEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "aiApiKey" TEXT,
ADD COLUMN     "aiDailyLimit" INTEGER NOT NULL DEFAULT 1000,
ADD COLUMN     "aiHourlyLimit" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN     "aiInfo" TEXT,
ADD COLUMN     "aiModel" TEXT,
ADD COLUMN     "aiPersonaName" TEXT,
ADD COLUMN     "aiProvider" TEXT NOT NULL DEFAULT 'openai';
