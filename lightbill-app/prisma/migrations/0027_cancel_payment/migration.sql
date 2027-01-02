-- Whether an admin, besides the owner, may cancel a wrongly recorded payment.
ALTER TABLE "Tenant" ADD COLUMN "adminCancelPayment" BOOLEAN NOT NULL DEFAULT false;
