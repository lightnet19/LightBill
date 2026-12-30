-- The bot stays quiet while staff handle a chat, and resumes after this many
-- minutes without a staff reply (0 = only once the chat is closed).
ALTER TABLE "Tenant" ADD COLUMN "staffHoldMinutes" INTEGER NOT NULL DEFAULT 60;

-- When staff last replied, or the chat was handed to them.
ALTER TABLE "ChatConversation" ADD COLUMN "staffActiveAt" TIMESTAMP(3);
UPDATE "ChatConversation" SET "staffActiveAt" = "lastMessageAt" WHERE "subject" = 'livechat';
