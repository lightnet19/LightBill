-- Automatic billing of used days when a customer stops, and reconnecting on a grace period.

ALTER TABLE "Tenant" ADD COLUMN "billUsageOnStop" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Tenant" ADD COLUMN "graceReconnects" BOOLEAN NOT NULL DEFAULT true;
