-- Penanda pemberitahuan proaktif gangguan: tiap jenis (gangguan, pulih) hanya
-- boleh dikirim sekali per gangguan.
-- AlterTable (ADD COLUMN: tabel NetworkIncident tidak perlu dibangun ulang)
ALTER TABLE "NetworkIncident" ADD COLUMN "noticeAt" DATETIME;
ALTER TABLE "NetworkIncident" ADD COLUMN "noticeCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "NetworkIncident" ADD COLUMN "resolvedNoticeAt" DATETIME;
ALTER TABLE "NetworkIncident" ADD COLUMN "resolvedNoticeCount" INTEGER NOT NULL DEFAULT 0;
