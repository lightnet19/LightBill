-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "clientLoginOtp" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ClientLoginOtp" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientLoginOtp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClientLoginOtp_customerId_createdAt_idx" ON "ClientLoginOtp"("customerId", "createdAt");

-- AddForeignKey
ALTER TABLE "ClientLoginOtp" ADD CONSTRAINT "ClientLoginOtp_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

