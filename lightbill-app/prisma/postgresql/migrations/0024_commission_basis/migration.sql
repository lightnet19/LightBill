-- Dasar komisi mitra. ISP yang sudah ada tetap memakai harga paket penuh sampai mengubahnya sendiri.
ALTER TABLE "Tenant" ADD COLUMN "commissionBasis" TEXT NOT NULL DEFAULT 'bill';
UPDATE "Tenant" SET "commissionBasis" = 'package';
