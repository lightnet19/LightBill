-- Invoice links saved with the server's own address (localhost) cannot be
-- opened by customers. Clearing them lets a working link be generated again.
UPDATE "Invoice" SET "paymentUrl" = NULL
WHERE "paymentUrl" LIKE '%://localhost%/invoice/%'
   OR "paymentUrl" LIKE '%://127.0.0.1%/invoice/%'
   OR "paymentUrl" LIKE '%://0.0.0.0%/invoice/%';
