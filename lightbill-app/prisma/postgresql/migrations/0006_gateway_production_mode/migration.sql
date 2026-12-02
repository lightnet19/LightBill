-- Tripay and Duitku always used their sandbox: there was no setting for
-- the live API. Existing ISPs stay on sandbox until they switch it on.

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "duitkuIsProduction" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tripayIsProduction" BOOLEAN NOT NULL DEFAULT false;
