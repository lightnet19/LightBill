-- Who is told about chats and tickets, and where each staff member is reached.
ALTER TABLE "Tenant" ADD COLUMN "staffAlerts" TEXT;
ALTER TABLE "Staff" ADD COLUMN "phone" TEXT;
ALTER TABLE "Staff" ADD COLUMN "telegramChatId" TEXT;
