-- Zona waktu per ISP; kosong = APP_TIMEZONE (bawaan Asia/Jakarta)
ALTER TABLE "Tenant" ADD COLUMN "timezone" TEXT;
