-- Address of an OpenAI-compatible service; NULL = the official OpenAI API.
ALTER TABLE "Tenant" ADD COLUMN "aiBaseUrl" TEXT;
