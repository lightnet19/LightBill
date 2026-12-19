-- AlterTable
ALTER TABLE "NetworkIncident" ADD COLUMN     "noticeAt" TIMESTAMP(3),
ADD COLUMN     "noticeCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "resolvedNoticeAt" TIMESTAMP(3),
ADD COLUMN     "resolvedNoticeCount" INTEGER NOT NULL DEFAULT 0;

