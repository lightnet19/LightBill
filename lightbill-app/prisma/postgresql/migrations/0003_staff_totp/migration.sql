-- AlterTable
ALTER TABLE "Staff" ADD COLUMN     "totpEnabledAt" TIMESTAMP(3),
ADD COLUMN     "totpLastStep" INTEGER,
ADD COLUMN     "totpPendingSecret" TEXT,
ADD COLUMN     "totpRecoveryCodes" TEXT,
ADD COLUMN     "totpSecret" TEXT;

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "requireAdminTotp" BOOLEAN NOT NULL DEFAULT false;

