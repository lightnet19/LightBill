-- CreateTable
CREATE TABLE "ClientLoginOtp" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "customerId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" DATETIME NOT NULL,
    "consumedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClientLoginOtp_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Tenant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "logo" TEXT,
    "address" TEXT,
    "phone" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "paymentGateway" TEXT NOT NULL DEFAULT 'none',
    "midtransClientKey" TEXT,
    "midtransServerKey" TEXT,
    "midtransIsProduction" BOOLEAN NOT NULL DEFAULT false,
    "xenditApiKey" TEXT,
    "xenditCallbackToken" TEXT,
    "ocrSpaceApiKey" TEXT,
    "tripayApiKey" TEXT,
    "tripayPrivateKey" TEXT,
    "tripayMerchantCode" TEXT,
    "duitkuMerchantCode" TEXT,
    "duitkuApiKey" TEXT,
    "chargeFeeToCustomer" BOOLEAN NOT NULL DEFAULT false,
    "enablePPN" BOOLEAN NOT NULL DEFAULT false,
    "ppnRate" REAL NOT NULL DEFAULT 11.0,
    "ppnType" TEXT NOT NULL DEFAULT 'exclusive',
    "enableAdminFee" BOOLEAN NOT NULL DEFAULT false,
    "adminFeeType" TEXT NOT NULL DEFAULT 'flat',
    "adminFeeValue" REAL NOT NULL DEFAULT 0,
    "lnbServerUrl" TEXT,
    "oltAlertEnabled" BOOLEAN NOT NULL DEFAULT false,
    "oltAlertThresholdWarn" REAL NOT NULL DEFAULT -26.0,
    "oltAlertThresholdCrit" REAL NOT NULL DEFAULT -28.0,
    "oltAlertAdminPhones" TEXT,
    "oltAlertTechPhones" TEXT,
    "oltHistoryRetentionDays" INTEGER NOT NULL DEFAULT 30,
    "requireAdminApproval" BOOLEAN NOT NULL DEFAULT true,
    "notificationRouting" TEXT NOT NULL DEFAULT 'wa_primary_telegram_fallback',
    "telegramBotToken" TEXT,
    "telegramBotName" TEXT,
    "telegramWebhookSecret" TEXT,
    "emailProvider" TEXT NOT NULL DEFAULT 'none',
    "emailFromAddress" TEXT,
    "emailSmtpHost" TEXT,
    "emailSmtpPort" INTEGER,
    "emailSmtpUser" TEXT,
    "emailSmtpPass" TEXT,
    "resendApiKey" TEXT,
    "requireAssetHandover" BOOLEAN NOT NULL DEFAULT false,
    "payrollTicketSlaHours" INTEGER NOT NULL DEFAULT 24,
    "payrollAttendanceMode" TEXT NOT NULL DEFAULT 'IN_ONLY',
    "payrollTaxDeduction" TEXT NOT NULL DEFAULT 'MANUAL',
    "churnAlgorithmMode" TEXT NOT NULL DEFAULT 'HEURISTIC',
    "churnAiApiKey" TEXT,
    "referralEnabled" BOOLEAN NOT NULL DEFAULT false,
    "referralRewardType" TEXT NOT NULL DEFAULT 'flat',
    "referralRewardValue" REAL NOT NULL DEFAULT 0,
    "referralRefereeRewardEnabled" BOOLEAN NOT NULL DEFAULT false,
    "referralRefereeRewardType" TEXT NOT NULL DEFAULT 'flat',
    "referralRefereeRewardValue" REAL NOT NULL DEFAULT 0,
    "clientLoginOtp" BOOLEAN NOT NULL DEFAULT false
);
INSERT INTO "new_Tenant" ("address", "adminFeeType", "adminFeeValue", "chargeFeeToCustomer", "churnAiApiKey", "churnAlgorithmMode", "createdAt", "duitkuApiKey", "duitkuMerchantCode", "emailFromAddress", "emailProvider", "emailSmtpHost", "emailSmtpPass", "emailSmtpPort", "emailSmtpUser", "enableAdminFee", "enablePPN", "id", "lnbServerUrl", "logo", "midtransClientKey", "midtransIsProduction", "midtransServerKey", "name", "notificationRouting", "ocrSpaceApiKey", "oltAlertAdminPhones", "oltAlertEnabled", "oltAlertTechPhones", "oltAlertThresholdCrit", "oltAlertThresholdWarn", "oltHistoryRetentionDays", "paymentGateway", "payrollAttendanceMode", "payrollTaxDeduction", "payrollTicketSlaHours", "phone", "ppnRate", "ppnType", "referralEnabled", "referralRefereeRewardEnabled", "referralRefereeRewardType", "referralRefereeRewardValue", "referralRewardType", "referralRewardValue", "requireAdminApproval", "requireAssetHandover", "resendApiKey", "slug", "telegramBotName", "telegramBotToken", "telegramWebhookSecret", "tripayApiKey", "tripayMerchantCode", "tripayPrivateKey", "updatedAt", "xenditApiKey", "xenditCallbackToken") SELECT "address", "adminFeeType", "adminFeeValue", "chargeFeeToCustomer", "churnAiApiKey", "churnAlgorithmMode", "createdAt", "duitkuApiKey", "duitkuMerchantCode", "emailFromAddress", "emailProvider", "emailSmtpHost", "emailSmtpPass", "emailSmtpPort", "emailSmtpUser", "enableAdminFee", "enablePPN", "id", "lnbServerUrl", "logo", "midtransClientKey", "midtransIsProduction", "midtransServerKey", "name", "notificationRouting", "ocrSpaceApiKey", "oltAlertAdminPhones", "oltAlertEnabled", "oltAlertTechPhones", "oltAlertThresholdCrit", "oltAlertThresholdWarn", "oltHistoryRetentionDays", "paymentGateway", "payrollAttendanceMode", "payrollTaxDeduction", "payrollTicketSlaHours", "phone", "ppnRate", "ppnType", "referralEnabled", "referralRefereeRewardEnabled", "referralRefereeRewardType", "referralRefereeRewardValue", "referralRewardType", "referralRewardValue", "requireAdminApproval", "requireAssetHandover", "resendApiKey", "slug", "telegramBotName", "telegramBotToken", "telegramWebhookSecret", "tripayApiKey", "tripayMerchantCode", "tripayPrivateKey", "updatedAt", "xenditApiKey", "xenditCallbackToken" FROM "Tenant";
DROP TABLE "Tenant";
ALTER TABLE "new_Tenant" RENAME TO "Tenant";
CREATE UNIQUE INDEX "Tenant_slug_key" ON "Tenant"("slug");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "ClientLoginOtp_customerId_createdAt_idx" ON "ClientLoginOtp"("customerId", "createdAt");

