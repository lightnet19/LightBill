-- Automatic billing of used days when a customer stops, and reconnecting on a grace period.

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "billUsageOnStop" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "graceReconnects" BOOLEAN NOT NULL DEFAULT true;
