-- Tickets opened by the WhatsApp and live-chat bots were stored in lower case,
-- so the ticket board, its filters and the assistant did not find them.
UPDATE "Ticket" SET "status" = UPPER("status") WHERE "status" <> UPPER("status");
UPDATE "Ticket" SET "priority" = UPPER("priority") WHERE "priority" <> UPPER("priority");
