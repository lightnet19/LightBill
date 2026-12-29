-- Vouchers a router has not received yet: the account settings to send, as JSON.
-- Null once the account exists (and for RADIUS routers, which hold no accounts).

-- AlterTable
ALTER TABLE "Voucher" ADD COLUMN     "routerPending" TEXT;
